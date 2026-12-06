// Never carry user-supplied ownership markers into a copied caption.
export function stripOwnerMarkers(caption) {
  return String(caption || '').replace(/\[shytphone_user:\d+\]/gi, '').trim();
}
export function isAllowedImageSize(size, maxBytes) {
  return size != null && Number.isFinite(Number(size)) && Number(size) > 0 && Number(size) <= maxBytes;
}
