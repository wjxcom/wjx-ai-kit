/** Readline still handles editing, CRLF and bracketed paste. Never forward secret input to the terminal. */
export declare function createCredentialPrompt(input?: NodeJS.ReadableStream, display?: NodeJS.WritableStream): {
    personalToken: (allowSkip?: boolean) => Promise<string>;
    secret: (label: string) => Promise<string>;
    question(label: string): Promise<string>;
    close: () => void;
};
