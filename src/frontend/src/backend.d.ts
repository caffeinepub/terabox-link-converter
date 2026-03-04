import type { Principal } from '@dfinity/principal';
import type { ActorMethod } from '@dfinity/agent';
import type { IDL } from '@dfinity/candid';

export interface ConversionRecord {
  'id' : bigint,
  'downloadUrl' : string,
  'fileName' : string,
  'fileSize' : string,
  'timestamp' : bigint,
  'inputUrl' : string,
  'isVideo' : boolean,
}
export interface FileInfo {
  'thumbnailUrl' : string,
  'downloadUrl' : string,
  'fileName' : string,
  'fileSize' : string,
  'streamUrl' : string,
  'isVideo' : boolean,
}
export type Result = { 'ok' : FileInfo } |
  { 'err' : string };
export interface TransformationInput {
  'context' : Uint8Array | number[],
  'response' : http_request_result,
}
export interface TransformationOutput {
  'status' : bigint,
  'body' : Uint8Array | number[],
  'headers' : Array<http_header>,
}
export interface http_header { 'value' : string, 'name' : string }
export interface http_request_result {
  'status' : bigint,
  'body' : Uint8Array | number[],
  'headers' : Array<http_header>,
}
export interface _SERVICE {
  'clearHistory' : ActorMethod<[], undefined>,
  'convertLink' : ActorMethod<[string], Result>,
  'getHistory' : ActorMethod<[], Array<ConversionRecord>>,
  'getSupportedDomains' : ActorMethod<[], Array<string>>,
  'transform' : ActorMethod<[TransformationInput], TransformationOutput>,
}
export declare const idlFactory: IDL.InterfaceFactory;
export declare const init: (args: { IDL: typeof IDL }) => IDL.Type[];
export type backendInterface = _SERVICE;
