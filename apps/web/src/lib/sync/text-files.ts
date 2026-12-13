const BINARY_TYPE =
  /^(image|audio|video|font)\/|^application\/(octet-stream|pdf|zip|x-tar|gzip|x-7z|wasm|vnd\.)/;

/** Whether a file can be shown, searched and copied as text. */
export function isTextFile(file: { type: string; filename: string }): boolean {
  return !BINARY_TYPE.test(file.type);
}
