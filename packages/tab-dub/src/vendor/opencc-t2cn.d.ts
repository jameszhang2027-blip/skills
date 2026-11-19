/** Minimal type shim for the vendored opencc-js "t → cn" bundle (single-file ESM,
 *  dictionaries embedded — see opencc-t2cn.LICENSE, Apache-2.0). */
export declare function Converter(opts: { from: string; to: string }): (text: string) => string
