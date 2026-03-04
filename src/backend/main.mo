import Text "mo:core/Text";
import Array "mo:core/Array";
import Time "mo:core/Time";
import Int "mo:core/Int";
import Nat "mo:core/Nat";
import Char "mo:core/Char";
import Types "mo:core/Types";
import Outcall "http-outcalls/outcall";

actor {

  // ---- Types ----

  public type FileInfo = {
    fileName : Text;
    fileSize : Text;
    downloadUrl : Text;
    thumbnailUrl : Text;
    isVideo : Bool;
    streamUrl : Text;
  };

  public type ConversionRecord = {
    id : Nat;
    inputUrl : Text;
    fileName : Text;
    fileSize : Text;
    downloadUrl : Text;
    isVideo : Bool;
    timestamp : Int;
  };

  // ---- Stable state ----

  var historyEntries : [ConversionRecord] = [];
  var nextId : Nat = 1;

  // ---- Char constants ----
  let QUOTE = Char.fromNat32(34);     // "
  let BACKSLASH = Char.fromNat32(92); // \

  // ---- Transform for HTTP outcalls ----

  public query func transform(input : Outcall.TransformationInput) : async Outcall.TransformationOutput {
    { input.response with headers = [] }
  };

  // ---- Supported domains ----

  let supportedDomains : [Text] = [
    "mirrobox.com", "www.mirrobox.com",
    "nephobox.com", "www.nephobox.com",
    "freeterabox.com", "www.freeterabox.com",
    "1024tera.com", "www.1024tera.com",
    "4funbox.co", "www.4funbox.co",
    "4funbox.com", "www.4funbox.com",
    "terabox.app", "www.terabox.app",
    "terabox.com", "www.terabox.com",
    "terabox.fun", "www.terabox.fun",
    "momerybox.com", "www.momerybox.com",
    "teraboxapp.com", "www.teraboxapp.com",
    "tibibox.com", "www.tibibox.com",
  ];

  // ---- Helpers ----

  func extractDomain(url : Text) : ?Text {
    let noProto = if (url.startsWith(#text "https://")) {
      url.trimStart(#text "https://")
    } else if (url.startsWith(#text "http://")) {
      url.trimStart(#text "http://")
    } else {
      url
    };
    let iter = noProto.split(#char '/');
    switch (iter.next()) {
      case (?d) { ?d.trim(#char ' ') };
      case null { null };
    }
  };

  func isDomainSupported(domain : Text) : Bool {
    supportedDomains.find(func d = d == domain) != null
  };

  func extractShortKey(url : Text) : ?Text {
    let u = url.trim(#char ' ');
    // Try /s/ pattern
    let sparts = u.split(#text "/s/");
    let _ = sparts.next();
    switch (sparts.next()) {
      case (?rest) {
        let kparts = rest.split(#char '/');
        switch (kparts.next()) {
          case (?k) {
            let qparts = k.split(#char '?');
            switch (qparts.next()) {
              case (?key) { if (key == "") null else ?key };
              case null { null };
            }
          };
          case null { null };
        }
      };
      case null {
        // Try surl= query param
        let qparts = u.split(#text "surl=");
        let _ = qparts.next();
        switch (qparts.next()) {
          case (?val) {
            let vparts = val.split(#char '&');
            switch (vparts.next()) {
              case (?v) { if (v == "") null else ?v };
              case null { null };
            }
          };
          case null { null };
        }
      };
    }
  };

  func isVideoFile(name : Text) : Bool {
    let lower = name.toLower();
    lower.endsWith(#text ".mp4") or
    lower.endsWith(#text ".mkv") or
    lower.endsWith(#text ".avi") or
    lower.endsWith(#text ".mov") or
    lower.endsWith(#text ".webm") or
    lower.endsWith(#text ".flv") or
    lower.endsWith(#text ".m4v") or
    lower.endsWith(#text ".wmv")
  };

  // Extract value of a JSON string field: finds `"key":"VALUE"` and returns VALUE
  func jsonGetText(json : Text, key : Text) : ?Text {
    let q = Text.fromChar(QUOTE);
    let needle = q # key # q # ":" # q;
    let parts = json.split(#text needle);
    let _ = parts.next();
    switch (parts.next()) {
      case (?after) {
        var result = "";
        var escaping = false;
        var done = false;
        for (c in after.chars()) {
          if (not done) {
            if (escaping) {
              result := result # Text.fromChar(c);
              escaping := false;
            } else if (c == BACKSLASH) {
              escaping := true;
            } else if (c == QUOTE) {
              done := true;
            } else {
              result := result # Text.fromChar(c);
            };
          };
        };
        if (result == "") null else ?result
      };
      case null { null };
    }
  };

  func addToHistory(record : ConversionRecord) {
    let updated = historyEntries.concat([record]);
    let len = updated.size();
    historyEntries := if (len > 20) {
      updated.sliceToArray(len - 20 : Int, len : Int)
    } else {
      updated
    };
  };

  // ---- Public API ----

  public func convertLink(url : Text) : async Types.Result<FileInfo, Text> {
    let domainOpt = extractDomain(url);
    switch (domainOpt) {
      case null { return #err("Invalid URL: could not extract domain.") };
      case (?domain) {
        if (not isDomainSupported(domain)) {
          return #err("Unsupported domain: " # domain # ". Please paste a valid TeraBox link.");
        };
      };
    };

    let keyOpt = extractShortKey(url);
    let shortKey = switch (keyOpt) {
      case null {
        return #err("Could not extract share key from URL. Make sure the link is a valid TeraBox share link.")
      };
      case (?k) { k };
    };

    let apiUrl = "https://www.terabox.com/api/shorturlinfo?app_id=250528&shorturl=" # shortKey # "&root=1";

    let responseText = try {
      await Outcall.httpGetRequest(
        apiUrl,
        [
          { name = "Accept"; value = "application/json" },
          { name = "Referer"; value = "https://www.terabox.com/" },
        ],
        transform,
      )
    } catch (_) {
      return #err("Network error: failed to reach TeraBox API. Please try again.");
    };

    if (not responseText.contains(#text "\"list\":[")) {
      return #err("TeraBox returned an error. The link may be invalid, expired, or private.");
    };

    let fileName = switch (jsonGetText(responseText, "server_filename")) {
      case (?n) { n };
      case null {
        switch (jsonGetText(responseText, "filename")) {
          case (?n) { n };
          case null { "Unknown File" };
        }
      };
    };

    let fileSize = switch (jsonGetText(responseText, "size")) {
      case (?s) { s };
      case null { "Unknown" };
    };

    let dlink = switch (jsonGetText(responseText, "dlink")) {
      case (?d) { d };
      case null { "" };
    };

    let thumbnailUrl = switch (jsonGetText(responseText, "url3")) {
      case (?t) { t };
      case null { "" };
    };

    let isVid = isVideoFile(fileName);

    let info : FileInfo = {
      fileName;
      fileSize;
      downloadUrl = dlink;
      thumbnailUrl;
      isVideo = isVid;
      streamUrl = if (isVid) dlink else "";
    };

    let record : ConversionRecord = {
      id = nextId;
      inputUrl = url;
      fileName;
      fileSize;
      downloadUrl = dlink;
      isVideo = isVid;
      timestamp = Time.now();
    };
    nextId += 1;
    addToHistory(record);

    #ok(info)
  };

  public query func getHistory() : async [ConversionRecord] {
    historyEntries.reverse()
  };

  public func clearHistory() : async () {
    historyEntries := [];
  };

  public query func getSupportedDomains() : async [Text] {
    supportedDomains
  };
};
