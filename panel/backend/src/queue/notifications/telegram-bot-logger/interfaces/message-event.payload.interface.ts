import { IInlineKeyboard } from './inline-keyboard.interface';

export interface IMessageEventPayload {
    message: string;
    chatId: string;
    threadId: string | undefined;
    textAttachment?: { filename: string; content: string };
    keyboard?: IInlineKeyboard[];
}
