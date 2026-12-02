export function extractWhatsAppText(message) {
  let content = message?.message;
  for (let depth = 0; depth < 4; depth += 1) {
    const wrapped = content?.ephemeralMessage?.message
      || content?.viewOnceMessage?.message
      || content?.viewOnceMessageV2?.message
      || content?.documentWithCaptionMessage?.message;
    if (!wrapped) break;
    content = wrapped;
  }
  return content?.conversation
    || content?.extendedTextMessage?.text
    || content?.imageMessage?.caption
    || content?.videoMessage?.caption
    || content?.documentMessage?.caption
    || content?.buttonsResponseMessage?.selectedDisplayText
    || content?.listResponseMessage?.title
    || '';
}
