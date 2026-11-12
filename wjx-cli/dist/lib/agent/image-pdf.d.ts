/** 图片转不成 PDF：消息直接给用户看。 */
export declare class ImagePdfError extends Error {
    constructor(message: string);
}
/** 按文件头判断是不是 jpg 或 png。 */
export declare function isImage(head: Uint8Array): boolean;
/** jpg 或 png 的字节 → 单页 PDF 的字节。 */
export declare function imageToPdf(input: Uint8Array): Buffer;
