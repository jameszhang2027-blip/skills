declare module 'mp4box' {
  const MP4Box: any
  export function createFile(): any
  export function appendBuffer(buffer: ArrayBuffer): void
  export function flush(): void
  export default MP4Box
}
