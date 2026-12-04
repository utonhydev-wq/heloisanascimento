/// <reference types="node" />
import { GoogleGenAI } from '@google/genai';
import type { IncomingMessage, ServerResponse } from 'node:http';

const STYLE_INSTRUCTION =
  'locutor comercial brasileiro jovem, energético, ritmo dinâmico de Reels com pausas curtas e ênfase nos valores';

const ttsAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

interface VercelRequest extends IncomingMessage {
  body?: unknown;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (data: unknown) => void;
  send: (body: Buffer | string) => void;
}

async function readJsonBody(req: VercelRequest): Promise<{ texto?: string }> {
  if (req.body && typeof req.body === 'object') {
    return req.body as { texto?: string };
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as { texto?: string };
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as { texto?: string };
  } catch {
    return {};
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!ttsAi) {
    res.status(204).end();
    return;
  }

  const body = await readJsonBody(req);
  const texto = typeof body.texto === 'string' ? body.texto.trim().slice(0, 700) : '';
  if (!texto) {
    res.status(400).json({ error: 'Texto obrigatório.' });
    return;
  }

  try {
    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: texto,
              speechMetadata: {
                style: STYLE_INSTRUCTION,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Puck' },
          },
        },
      },
    });

    const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    const base64Audio = inlineData?.data;
    if (!base64Audio) {
      res.status(204).end();
      return;
    }

    const mimeType = inlineData?.mimeType || 'audio/wav';
    const audioBuffer = Buffer.from(base64Audio, 'base64');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(audioBuffer);
  } catch (err) {
    console.error('Gemini TTS /api/voz error:', err);
    res.status(502).json({ error: 'TTS upstream error' });
  }
}
