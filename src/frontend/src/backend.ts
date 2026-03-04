// AUTO-GENERATED backend bindings
import { Actor, HttpAgent } from "@icp-sdk/core/agent";
import { IDL } from "@icp-sdk/core/candid";
import type { _SERVICE } from "./backend.d";

export type backendInterface = _SERVICE;

export interface CreateActorOptions {
  agentOptions?: {
    identity?: any;
    host?: string;
  };
}

// ExternalBlob: wrapper for blob/file data used in storage-backed fields
export class ExternalBlob {
  private url?: string;
  private bytes?: Uint8Array;
  public onProgress?: (progress: number) => void;

  static fromURL(url: string): ExternalBlob {
    const blob = new ExternalBlob();
    blob.url = url;
    return blob;
  }

  static fromBytes(bytes: Uint8Array): ExternalBlob {
    const blob = new ExternalBlob();
    blob.bytes = bytes;
    return blob;
  }

  async getBytes(): Promise<Uint8Array> {
    if (this.bytes) return this.bytes;
    if (this.url) {
      const resp = await fetch(this.url);
      const buf = await resp.arrayBuffer();
      return new Uint8Array(buf);
    }
    return new Uint8Array();
  }

  getURL(): string | undefined {
    return this.url;
  }
}

export const idlFactory = ({ IDL }: { IDL: any }) => {
  const FileInfo = IDL.Record({
    thumbnailUrl: IDL.Text,
    downloadUrl: IDL.Text,
    fileName: IDL.Text,
    fileSize: IDL.Text,
    streamUrl: IDL.Text,
    isVideo: IDL.Bool,
  });
  const Result = IDL.Variant({ ok: FileInfo, err: IDL.Text });
  const ConversionRecord = IDL.Record({
    id: IDL.Nat,
    downloadUrl: IDL.Text,
    fileName: IDL.Text,
    fileSize: IDL.Text,
    timestamp: IDL.Int,
    inputUrl: IDL.Text,
    isVideo: IDL.Bool,
  });
  const http_header = IDL.Record({ value: IDL.Text, name: IDL.Text });
  const http_request_result = IDL.Record({
    status: IDL.Nat,
    body: IDL.Vec(IDL.Nat8),
    headers: IDL.Vec(http_header),
  });
  const TransformationInput = IDL.Record({
    context: IDL.Vec(IDL.Nat8),
    response: http_request_result,
  });
  const TransformationOutput = IDL.Record({
    status: IDL.Nat,
    body: IDL.Vec(IDL.Nat8),
    headers: IDL.Vec(http_header),
  });
  return IDL.Service({
    clearHistory: IDL.Func([], [], []),
    convertLink: IDL.Func([IDL.Text], [Result], []),
    getHistory: IDL.Func([], [IDL.Vec(ConversionRecord)], ["query"]),
    getSupportedDomains: IDL.Func([], [IDL.Vec(IDL.Text)], ["query"]),
    transform: IDL.Func([TransformationInput], [TransformationOutput], ["query"]),
  });
};

export const init = ({ IDL }: { IDL: any }) => [];

export function createActor(
  canisterId: string,
  _uploadFile?: (file: ExternalBlob) => Promise<Uint8Array>,
  _downloadFile?: (bytes: Uint8Array) => Promise<ExternalBlob>,
  options?: CreateActorOptions,
): backendInterface {
  const agent = HttpAgent.createSync({
    host: options?.agentOptions?.identity ? undefined : "https://icp0.io",
    ...options?.agentOptions,
  });

  return Actor.createActor<backendInterface>(idlFactory, {
    agent,
    canisterId,
  });
}
