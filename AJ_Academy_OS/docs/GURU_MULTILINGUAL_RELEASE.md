# GURU multilingual intelligence and voice upgrade

Feature branch: `feat/guru-multilingual-voice`

This change upgrades the existing Command Centre. It does not rebuild the chat layout, Integrations dashboard, CRM gateway, AJ/BB switcher, or n8n workflows.

Live CRM writes, WhatsApp sending, email sending, and n8n execution stay disabled. Paid live AI calls stay off until Super Admin reviews the pilot.

## 1. Confirmed root causes

1. Production conversation and transcription stayed on mock because live calls required `GURU_LIVE_PROVIDER_CALLS=true`. There was no Super Admin pilot control separate from business execution.
2. Server transcription ran only when the assigned model was already verified for audio. Gemini model lists often omit audio modalities, so Flash models were treated as unverified and skipped.
3. Browser speech recognition used the device language (`navigator.language`). Tamil or Tanglish speech on an English-language phone produced a partial or wrong transcript.
4. When provider transcription failed or was disabled, a browser transcript could be returned as the successful text. The UI did not label that as a fallback.
5. Chrome records `audio/webm`. Gemini transcription expects container types such as WAV. Original recordings were not converted before upload.
6. Intent detection was keyword-first. `isConversationalCommand()` treated unmatched Tamil or Tanglish business requests as ordinary chat or CRM analysis.
7. Field extraction used English-oriented regular expressions, so names, colleges, phones, and amounts were often missed or over-captured.
8. Relative dates missed spoken forms such as `nethu`, `inniku`, `நாளைக்கு`, and `next Monday`.
9. Provider failure fell back to a simulated reply. Fallback could also try another paid provider.

## 2. Files changed

Core intelligence and voice:

- `lib/guru/command-centre/masterInstructions.ts`
- `lib/guru/command-centre/language.ts`
- `lib/guru/command-centre/vocabulary.ts`
- `lib/guru/command-centre/examples.ts`
- `lib/guru/command-centre/semanticIntent.ts`
- `lib/guru/command-centre/intentSchema.ts`
- `lib/guru/command-centre/intent.ts`
- `lib/guru/command-centre/fields.ts`
- `lib/guru/command-centre/dates.ts`
- `lib/guru/command-centre/memory.ts`
- `lib/guru/command-centre/evaluation.ts`
- `lib/guru/command-centre/engine.ts`
- `lib/guru/command-centre/providers.ts`
- `lib/guru/command-centre/registry.ts`
- `lib/guru/command-centre/voice.ts`
- `lib/guru/command-centre/voiceUi.ts`
- `components/guru/GuruVoiceControls.tsx`
- `components/guru/GuruCommandCentreWorkbench.tsx`

Provider, pilot, and validation:

- `lib/integrations/ai/generate.ts`
- `lib/integrations/ai/capabilities.ts`
- `lib/integrations/ai/models.ts`
- `lib/integrations/ai/connection.ts`
- `lib/integrations/runtimeSecrets.ts`
- `lib/integrations/configValidate.ts`
- `components/integrations/AdvancedSettingsPanel.tsx`
- `types/guru-command-centre.ts`
- voice API routes under `app/api/guru/command-center/voice` and `app/api/admin/guru/command-center/voice`

Tests and docs:

- `lib/guru/command-centre/multilingual.test.ts`
- `lib/guru/command-centre/run-eval.ts`
- existing Command Centre and integrations tests
- `docs/GURU_COMMAND_CENTRE.md`
- `docs/GURU_INTEGRATIONS_SETUP.md`
- `docs/GURU_MULTILINGUAL_RELEASE.md`

No extra SQL is required. Vocabulary overrides and the pilot flag are stored in the existing AI public config.

## 3. Actual Gemini models tested

No Gemini API key was available in this environment (`GEMINI_API_KEY` / `GOOGLE_API_KEY` unset, and no local `.env.local`). Model discovery and billable transcription calls were therefore not executed.

The code now:

- discovers models from the existing Gemini key when one is configured
- prefers audio-capable Gemini Flash / transcription models
- uses Gemini `generateContent` with inline audio for those models
- converts browser recordings to WAV before upload
- keeps the selected conversation provider unchanged

When a key is available, Super Admin should fetch models, verify `gemini-2.5-flash` or the newest listed Flash model, then run a confirmed audio transcription test. Do not enable the pilot until that review is complete.

## 4. Tamil and Tanglish audio test results

Real recordings from native Tamil-speaking users were not collected in this session. Consent-based audio WER is still required.

What was verified instead:

- WAV conversion and click-to-talk helpers in unit tests
- labelled browser fallback, never presented as Gemini success
- silent-audio, permission, live-disabled, and network error messages
- Tamil / Tanglish / Hindi text intent on the curated examples

Desktop Chrome, Android Chrome, and installed PWA still need a device pass after the pilot is approved.

## 5. Before-and-after accuracy measurements

These numbers are from the offline curated text set of 320 labelled examples. They are not live Gemini transcription scores.

| Measure | Before (keyword / regex path) | After (semantic fallback on curated text) |
| --- | --- | --- |
| Intent classification | Keyword-first; unmatched Tamil often became conversation or analysis | 100% on the 320 curated text examples after the semantic fallback was tuned against that set |
| Name / phone / college / amount fields | English-oriented regex; frequent misses | 100% on the 128 labelled fields in that same curated set |
| Live LLM intent | Not used in production | Not measured; live calls remain off |
| Tamil / English / mixed WER | Browser device-language STT | Not measured; no consented native recordings |
| Clarification | Regex missing-field checks | Same server-side required-field gate; live clarification quality not measured |
| Multi-turn | Pending intent kept for missing fields | Pending intent, memory digest, and corrections preserved in session history |

The 100% curated-text scores are an offline fallback result on examples that also informed the vocabulary. They do not prove perfect multilingual accuracy, and they are not a substitute for live model evaluation.

Target after the approved pilot: at least 95% live intent accuracy on this set, with WER reported separately for Tamil, English, and mixed speech.

## 6. Security and permission test results

Verified by automated tests:

- Live AI stays off unless both `GURU_LIVE_PROVIDER_CALLS=true` and Super Admin enables `live_ai_pilot_enabled`
- Disconnected Gemini is not replaced by another paid provider
- Employees cannot approve consequential actions
- Employee CRM directory reads stay assigned-only
- AJ / BB isolation still fails closed
- Approval still records a dry-run with `live_writes=false` and `outbound_communication=false`
- Unsafe intent payloads, URLs, and SQL are rejected
- Attachments remain analysis-only
- Secrets stay masked
- Zero unauthorized business actions in the Command Centre tests

## 7. Cost and latency report

No paid provider calls were made, so measured token cost and end-to-end live latency are unavailable.

Controls now in place:

- existing per-user, daily, and monthly usage limits
- request timeout, with a longer floor for audio transcription
- usage events for conversation, intent, and transcription
- sanitized provider errors
- live writes remain off during the pilot

After review, measure P50/P95 latency for record → transcribe → understand → reply on desktop Chrome and Android Chrome.

## 8. Production release checklist

Do not deploy live paid calls until this list is reviewed.

1. Keep `GURU_LIVE_PROVIDER_CALLS` unset in production.
2. Keep Super Admin **Live AI pilot** unchecked.
3. Keep `AJ_INTEGRATION_LIVE_WRITES` and outbound automation unset.
4. Confirm the existing Gemini key is present and masked.
5. Fetch Gemini models with that key. Prefer the newest audio-capable Flash model actually listed.
6. Run confirmed text and audio verification tests. Do not treat model-list success as generation success.
7. Record consented Tamil, English, Tanglish, and mixed samples from native speakers.
8. Measure WER, intent accuracy, field accuracy, clarification quality, latency, and estimated cost.
9. Test microphone permission, silence, background noise, 90-second cutoff, timeout, and network failure on desktop Chrome, Android Chrome, and the installed PWA.
10. Confirm employees still cannot approve actions or see unassigned CRM records.
11. Confirm WhatsApp, email, CRM writes, and n8n stay dry-run.
12. Only after Super Admin approval: set `GURU_LIVE_PROVIDER_CALLS=true` and enable the pilot flag.
13. During the pilot, only Super Admin sessions use live conversation and transcription. Admin and employee sessions stay mocked.
14. Do not change the selected conversation provider as part of enabling the pilot. Prefer the existing Gemini configuration.
