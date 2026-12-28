import { convert, type ConvertRequest } from './convert';

addEventListener('message', ({ data }: MessageEvent<ConvertRequest>) => postMessage(convert(data)));
