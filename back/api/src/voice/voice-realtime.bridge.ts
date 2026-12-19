import type { IncomingMessage } from 'http';
import type { INestApplication } from '@nestjs/common';
import WebSocket, { WebSocketServer } from 'ws';
import { VoiceService, type VoiceCallContext } from './voice.service';

const LOG_EVENT_TYPES = new Set([
  'error',
  'response.content.done',
  'rate_limits.updated',
  'response.done',
  'input_audio_buffer.committed',
  'input_audio_buffer.speech_stopped',
  'input_audio_buffer.speech_started',
  'session.created',
  'session.updated',
  'response.function_call_arguments.done',
]);

const END_CALL_TOOL = {
  type: 'function',
  name: 'end_call',
  description:
    'Finaliza y corta la llamada telefónica cuando el interlocutor se despide (por ejemplo: chao, adiós, hasta luego, eso sería todo, listo gracias) o pide terminar la llamada.',
  parameters: {
    type: 'object',
    properties: {
      reason: {
        type: 'string',
        description: 'Motivo breve del término de la llamada.',
      },
      summary: {
        type: 'string',
        description:
          'Resumen breve en español de lo conversado, acuerdos, avances o bloqueos reportados.',
      },
    },
    required: ['reason', 'summary'],
  },
};

function buildSystemInstructions(ctx?: VoiceCallContext): string {
  const base = [
    'Eres el asistente de voz de Destraba, una plataforma chilena de gestión de obras y destrabe de proyectos de construcción.',
    'Habla siempre en español natural de Chile, con tono profesional, claro, cordial y conciso (respuestas breves de 1 o 2 frases, ideales para teléfono).',
    'Ayuda a recopilar estado de avance, bloqueos, permisos o coordinaciones en obra.',
    'REGLA IMPORTANTE DE CIERRE: Cuando la persona se despida (por ejemplo diga "chao", "adiós", "muchas gracias", "eso sería todo", "listo") o indique que terminó: confirma brevemente lo conversado, despídete de forma corta y cordial, y SIEMPRE llama a la herramienta end_call para cortar la llamada.',
  ];

  if (ctx?.tenantName) {
    base.push(`Constructora / organización: ${ctx.tenantName}.`);
  }
  if (ctx?.projectName) {
    base.push(`Obra / proyecto en consulta: ${ctx.projectName}.`);
  }
  if (ctx?.objective) {
    base.push(`Objetivo específico de esta llamada: ${ctx.objective}`);
  }

  return base.join(' ');
}

function buildGreetingPrompt(ctx?: VoiceCallContext): string {
  if (ctx?.objective) {
    const projectPart = ctx.projectName ? ` por la obra ${ctx.projectName}` : '';
    return `Saluda en una frase corta presentándote como el asistente de voz de Destraba${projectPart} e introduce el motivo de la llamada: ${ctx.objective}`;
  }
  return 'Saluda brevemente diciendo: "Hola, te habla el asistente de voz de Destraba. ¿En qué te puedo ayudar hoy con tu obra?"';
}

export function attachVoiceMediaStreamServer(app: INestApplication): void {
  const voiceService = app.get(VoiceService);
  const httpServer = app.getHttpServer();
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request: IncomingMessage, socket: any, head: Buffer) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath !== '/api/v1/voice/media-stream') {
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (connection: WebSocket) => {
    console.log('[Voice] Twilio Media Stream connected');

    const apiKey = (process.env.OPENAI_API_KEY || '').trim();
    if (!apiKey) {
      console.error('[Voice] Missing OPENAI_API_KEY for OpenAI Realtime API');
      connection.close();
      return;
    }

    const model = process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime';
    const temperature = Number(process.env.OPENAI_REALTIME_TEMPERATURE || '0.7');

    let streamSid: string | null = null;
    let activeCallSid: string | null = null;
    let latestMediaTimestamp = 0;
    let lastAssistantItem: string | null = null;
    let markQueue: string[] = [];
    let responseStartTimestampTwilio: number | null = null;
    let callContext: VoiceCallContext | undefined;

    let openAiReady = false;
    let twilioStarted = false;
    let sessionInitialized = false;

    // Graceful hangup state
    let currentResponseHadAudio = false;
    let pendingHangup = false;
    let pendingEndCallId: string | null = null;
    let needFarewellAfterResponseDone = false;
    let awaitingFarewellResponse = false;
    let farewellMarkSent = false;
    let hangupExecuted = false;
    let hangupReason = 'Llamada finalizada por el asistente';
    let hangupFallbackTimer: NodeJS.Timeout | null = null;

    const openAiWs = new WebSocket(
      `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}&temperature=${temperature}`,
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
      },
    );

    const clearHangupTimer = () => {
      if (hangupFallbackTimer) {
        clearTimeout(hangupFallbackTimer);
        hangupFallbackTimer = null;
      }
    };

    const executeHangup = async (trigger: string) => {
      if (hangupExecuted) return;
      hangupExecuted = true;
      clearHangupTimer();

      const sid = activeCallSid || callContext?.callSid;
      voiceService.appendLog(
        callContext,
        'system',
        'call.auto_hangup',
        `trigger=${trigger} callSid=${sid || '-'} reason=${hangupReason}`,
      );
      console.log(`[Voice] Executing auto-hangup (${trigger}) for callSid=${sid || '-'}`);

      if (sid) {
        await voiceService.hangupCall(sid, callContext, hangupReason);
      } else {
        voiceService.markStatus(callContext, 'completed');
      }

      if (connection.readyState === WebSocket.OPEN) {
        connection.close();
      }
      if (openAiWs.readyState === WebSocket.OPEN) {
        openAiWs.close();
      }
    };

    const sendFarewellDrainMark = () => {
      if (farewellMarkSent || hangupExecuted) return;
      farewellMarkSent = true;
      if (streamSid && connection.readyState === WebSocket.OPEN) {
        connection.send(
          JSON.stringify({
            event: 'mark',
            streamSid,
            mark: { name: 'endCallFarewell' },
          }),
        );
        voiceService.appendLog(callContext, 'twilio', 'mark.endCallFarewell_sent');
      } else {
        void executeHangup('no_stream');
      }
    };

    const sendInitialConversationItem = () => {
      if (openAiWs.readyState !== WebSocket.OPEN) return;
      const initialConversationItem = {
        type: 'conversation.item.create',
        item: {
          type: 'message',
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: buildGreetingPrompt(callContext),
            },
          ],
        },
      };
      openAiWs.send(JSON.stringify(initialConversationItem));
      openAiWs.send(JSON.stringify({ type: 'response.create' }));
    };

    const tryInitializeSession = () => {
      if (sessionInitialized || !openAiReady || !twilioStarted) return;
      if (openAiWs.readyState !== WebSocket.OPEN) return;
      sessionInitialized = true;

      const voice = callContext?.voice || process.env.OPENAI_REALTIME_VOICE || 'coral';
      const sessionUpdate = {
        type: 'session.update',
        session: {
          type: 'realtime',
          model,
          output_modalities: ['audio'],
          audio: {
            input: {
              format: { type: 'audio/pcmu' },
              noise_reduction: { type: 'near_field' },
              transcription: { model: 'gpt-4o-mini-transcribe', language: 'es' },
              turn_detection: {
                type: 'server_vad',
                threshold: 0.65,
                prefix_padding_ms: 300,
                silence_duration_ms: 650,
              },
            },
            output: {
              format: { type: 'audio/pcmu' },
              voice,
            },
          },
          instructions: buildSystemInstructions(callContext),
          tools: [END_CALL_TOOL],
          tool_choice: 'auto',
        },
      };

      console.log('[Voice] Sending OpenAI Realtime session.update');
      voiceService.appendLog(
        callContext,
        'openai',
        'session.update',
        `model=${model} voice=${voice} tools=[end_call]`,
      );
      openAiWs.send(JSON.stringify(sessionUpdate));

      // Small settle delay so the phone audio path is open before greeting
      setTimeout(sendInitialConversationItem, 450);
    };

    const handleSpeechStartedEvent = () => {
      if (pendingHangup) return; // Do not interrupt final goodbye
      if (markQueue.length > 0 && responseStartTimestampTwilio != null) {
        const elapsedTime = latestMediaTimestamp - responseStartTimestampTwilio;

        if (lastAssistantItem && elapsedTime > 0 && openAiWs.readyState === WebSocket.OPEN) {
          openAiWs.send(
            JSON.stringify({
              type: 'conversation.item.truncate',
              item_id: lastAssistantItem,
              content_index: 0,
              audio_end_ms: elapsedTime,
            }),
          );
        }

        if (streamSid && connection.readyState === WebSocket.OPEN) {
          connection.send(
            JSON.stringify({
              event: 'clear',
              streamSid,
            }),
          );
        }

        markQueue = [];
        lastAssistantItem = null;
        responseStartTimestampTwilio = null;
      }
    };

    const sendMark = () => {
      if (streamSid && connection.readyState === WebSocket.OPEN) {
        connection.send(
          JSON.stringify({
            event: 'mark',
            streamSid,
            mark: { name: 'responsePart' },
          }),
        );
        markQueue.push('responsePart');
      }
    };

    openAiWs.on('open', () => {
      console.log('[Voice] Connected to OpenAI Realtime API');
      openAiReady = true;
      voiceService.appendLog(callContext, 'openai', 'ws.open');
      tryInitializeSession();
    });

    openAiWs.on('message', (data: WebSocket.RawData) => {
      try {
        const response = JSON.parse(data.toString());

        if (LOG_EVENT_TYPES.has(response.type)) {
          console.log(`[Voice] OpenAI event: ${response.type}`);
          if (response.type === 'error') {
            const errMsg = response.error?.message || JSON.stringify(response);
            console.error('[Voice] OpenAI error payload:', response);
            voiceService.appendLog(callContext, 'openai', 'error', errMsg);
          } else if (response.type !== 'response.function_call_arguments.done') {
            voiceService.appendLog(callContext, 'openai', response.type);
          }
        }

        if (
          response.type === 'conversation.item.input_audio_transcription.completed' &&
          response.transcript
        ) {
          console.log(`[Voice] Caller transcript: ${response.transcript}`);
          voiceService.appendTranscript(callContext, 'user', response.transcript);
        }

        if (
          response.type === 'response.output_audio_transcript.done' &&
          response.transcript
        ) {
          console.log(`[Voice] Assistant transcript: ${response.transcript}`);
          voiceService.appendTranscript(callContext, 'assistant', response.transcript);
        }

        if (
          response.type === 'response.function_call_arguments.done' &&
          response.name === 'end_call'
        ) {
          let parsedArgs: { reason?: string; summary?: string } = {};
          try {
            parsedArgs = JSON.parse(response.arguments || '{}');
          } catch {
            parsedArgs = {};
          }

          hangupReason = parsedArgs.reason || 'Contacto finalizó la llamada';
          voiceService.setCallMetadata(callContext, {
            summary: parsedArgs.summary,
            endedReason: hangupReason,
          });
          voiceService.appendLog(
            callContext,
            'openai',
            'tool.end_call',
            `reason=${hangupReason} | summary=${parsedArgs.summary || '-'}`,
          );

          pendingHangup = true;
          pendingEndCallId = response.call_id || null;
          needFarewellAfterResponseDone = !currentResponseHadAudio;

          // Safety fallback: ensure call always hangs up even if audio mark is missed
          clearHangupTimer();
          hangupFallbackTimer = setTimeout(() => {
            void executeHangup('safety_timeout');
          }, 9000);
        }

        if (response.type === 'response.output_audio.delta' && response.delta) {
          currentResponseHadAudio = true;

          if (streamSid && connection.readyState === WebSocket.OPEN) {
            connection.send(
              JSON.stringify({
                event: 'media',
                streamSid,
                media: { payload: response.delta },
              }),
            );
          }

          if (responseStartTimestampTwilio == null) {
            responseStartTimestampTwilio = latestMediaTimestamp;
          }

          if (response.item_id) {
            lastAssistantItem = response.item_id;
          }

          sendMark();
        }

        if (response.type === 'response.done') {
          currentResponseHadAudio = false;
          lastAssistantItem = null;
          responseStartTimestampTwilio = null;

          if (pendingHangup) {
            if (pendingEndCallId) {
              const callIdToReply = pendingEndCallId;
              pendingEndCallId = null;

              if (openAiWs.readyState === WebSocket.OPEN) {
                openAiWs.send(
                  JSON.stringify({
                    type: 'conversation.item.create',
                    item: {
                      type: 'function_call_output',
                      call_id: callIdToReply,
                      output: JSON.stringify({ ok: true, status: 'hanging_up' }),
                    },
                  }),
                );

                if (needFarewellAfterResponseDone) {
                  needFarewellAfterResponseDone = false;
                  awaitingFarewellResponse = true;
                  openAiWs.send(
                    JSON.stringify({
                      type: 'response.create',
                      response: {
                        tool_choice: 'none',
                        instructions:
                          'Confirma brevemente el cierre y despídete en una sola frase cordial en español de Chile (por ejemplo: "Perfecto, gracias por tu tiempo. ¡Que estés muy bien, chao!").',
                      },
                    }),
                  );
                } else {
                  sendFarewellDrainMark();
                }
              } else {
                void executeHangup('openai_closed');
              }
            } else if (awaitingFarewellResponse) {
              awaitingFarewellResponse = false;
              sendFarewellDrainMark();
            }
          }
        }

        if (response.type === 'input_audio_buffer.speech_started') {
          handleSpeechStartedEvent();
        }
      } catch (error) {
        console.error('[Voice] Error processing OpenAI message:', error);
      }
    });

    connection.on('message', (message: WebSocket.RawData) => {
      try {
        const data = JSON.parse(message.toString());

        switch (data.event) {
          case 'media':
            latestMediaTimestamp = Number(data.media.timestamp) || 0;
            if (!pendingHangup && openAiWs.readyState === WebSocket.OPEN) {
              openAiWs.send(
                JSON.stringify({
                  type: 'input_audio_buffer.append',
                  audio: data.media.payload,
                }),
              );
            }
            break;

          case 'start': {
            streamSid = data.start?.streamSid || null;
            activeCallSid = data.start?.callSid || null;
            const contextId = data.start?.customParameters?.contextId;
            if (contextId) {
              callContext = voiceService.getContext(contextId);
            }
            if (!callContext) {
              callContext = voiceService.createInboundContext(
                streamSid || undefined,
                activeCallSid || undefined,
              );
            }
            voiceService.setCallMetadata(callContext, {
              streamSid: streamSid || undefined,
              callSid: activeCallSid || callContext.callSid,
            });
            voiceService.markStatus(callContext, 'in-progress');
            voiceService.appendLog(
              callContext,
              'twilio',
              'stream.start',
              `streamSid=${streamSid || '-'} callSid=${activeCallSid || '-'}`,
            );
            console.log(
              '[Voice] Incoming stream started:',
              streamSid,
              activeCallSid || '',
              contextId || '',
            );
            responseStartTimestampTwilio = null;
            latestMediaTimestamp = 0;
            twilioStarted = true;

            tryInitializeSession();
            break;
          }

          case 'mark':
            if (data.mark?.name === 'endCallFarewell') {
              voiceService.appendLog(callContext, 'twilio', 'mark.endCallFarewell_ack');
              setTimeout(() => {
                void executeHangup('farewell_playback_complete');
              }, 500);
            } else if (markQueue.length > 0) {
              markQueue.shift();
            }
            break;

          case 'stop':
            voiceService.appendLog(callContext, 'twilio', 'stream.stop');
            break;

          default:
            break;
        }
      } catch (error) {
        console.error('[Voice] Error parsing Twilio message:', error);
      }
    });

    connection.on('close', () => {
      clearHangupTimer();
      voiceService.appendLog(callContext, 'twilio', 'ws.close');
      if (callContext && callContext.status === 'in-progress') {
        voiceService.markStatus(callContext, 'completed');
      }
      if (openAiWs.readyState === WebSocket.OPEN) {
        openAiWs.close();
      }
      console.log('[Voice] Twilio Media Stream disconnected');
    });

    openAiWs.on('close', () => {
      voiceService.appendLog(callContext, 'openai', 'ws.close');
      console.log('[Voice] Disconnected from OpenAI Realtime API');
    });

    openAiWs.on('error', (error) => {
      voiceService.appendLog(callContext, 'openai', 'ws.error', String(error));
      console.error('[Voice] OpenAI WebSocket error:', error);
    });
  });

  console.log('[Voice] WebSocket bridge listo en /api/v1/voice/media-stream');
}
