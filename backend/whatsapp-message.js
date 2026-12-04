import { extractMessageContent } from '@whiskeysockets/baileys';

function getWhatsAppContent(message) {
  return extractMessageContent(message?.message);
}

export function extractWhatsAppMessage(message) {
  const content = getWhatsAppContent(message);
  const image = content?.imageMessage;
  const sticker = content?.stickerMessage;
  const imageDocument = content?.documentMessage?.mimetype?.startsWith('image/')
    ? content.documentMessage
    : null;
  const location = content?.locationMessage || content?.liveLocationMessage;
  const latitude = Number(location?.degreesLatitude ?? location?.latitude);
  const longitude = Number(location?.degreesLongitude ?? location?.longitude);
  const hasCoordinates = Number.isFinite(latitude)
    && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;

  return {
    text: extractWhatsAppText(message)
      || location?.name
      || location?.address
      || '',
    mediaType: image || imageDocument ? 'image' : sticker ? 'sticker' : location ? 'location' : null,
    mimeType: sticker ? 'image/webp' : image?.mimetype || imageDocument?.mimetype || 'image/jpeg',
    mediaUrl: location && hasCoordinates
      ? `https://maps.google.com/?q=${latitude},${longitude}`
      : null,
  };
}

export function extractWhatsAppText(message) {
  const content = getWhatsAppContent(message);
  return content?.conversation
    || content?.extendedTextMessage?.text
    || content?.imageMessage?.caption
    || content?.videoMessage?.caption
    || content?.documentMessage?.caption
    || content?.buttonsResponseMessage?.selectedDisplayText
    || content?.listResponseMessage?.title
    || '';
}
