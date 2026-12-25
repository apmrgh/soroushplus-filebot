/** استخراج اطلاعات فایل از یک پیام دریافتی */

export function extractMedia(message) {
  if (!message) return null;

  const { animation, document, photo, video, audio, voice, video_note: videoNote, sticker } = message;

  // ترتیب مهم است: animation قبل از document چک می‌شود چون سرور برای گیف هر دو را می‌فرستد.
  if (animation) {
    return {
      kind: 'animation',
      fileId: animation.file_id,
      uniqueId: animation.file_unique_id,
      size: animation.file_size,
      mime: animation.mime_type,
      name: animation.file_name,
    };
  }

  if (document) {
    return {
      kind: 'document',
      fileId: document.file_id,
      uniqueId: document.file_unique_id,
      size: document.file_size,
      mime: document.mime_type,
      name: document.file_name,
    };
  }

  if (Array.isArray(photo) && photo.length) {
    const largest = [...photo].sort((a, b) => (Number(a.file_size) || 0) - (Number(b.file_size) || 0)).pop();
    return {
      kind: 'photo',
      fileId: largest.file_id,
      uniqueId: largest.file_unique_id,
      size: largest.file_size,
      mime: 'image/jpeg',
      name: null,
    };
  }

  if (video) {
    return {
      kind: 'video',
      fileId: video.file_id,
      uniqueId: video.file_unique_id,
      size: video.file_size,
      mime: video.mime_type,
      name: video.file_name,
    };
  }

  if (audio) {
    return {
      kind: 'audio',
      fileId: audio.file_id,
      uniqueId: audio.file_unique_id,
      size: audio.file_size,
      mime: audio.mime_type,
      name: audio.file_name,
    };
  }

  if (voice) {
    return {
      kind: 'voice',
      fileId: voice.file_id,
      uniqueId: voice.file_unique_id,
      size: voice.file_size,
      mime: voice.mime_type || 'audio/ogg',
      name: null,
    };
  }

  if (videoNote) {
    return {
      kind: 'video_note',
      fileId: videoNote.file_id,
      uniqueId: videoNote.file_unique_id,
      size: videoNote.file_size,
      mime: 'video/mp4',
      name: null,
    };
  }

  if (sticker) {
    const ext = sticker.is_animated ? '.tgs' : sticker.is_video ? '.webm' : '.webp';
    return {
      kind: 'sticker',
      fileId: sticker.file_id,
      uniqueId: sticker.file_unique_id,
      size: sticker.file_size,
      mime: sticker.is_animated ? 'application/x-tgsticker' : sticker.is_video ? 'video/webm' : 'image/webp',
      name: `sticker${sticker.emoji ? `_${sticker.emoji}` : ''}${ext}`,
    };
  }

  return null;
}

export function kindLabel(kind) {
  return (
    {
      document: '📄 فایل',
      photo: '🖼 عکس',
      video: '🎬 ویدیو',
      animation: '🎞 گیف',
      audio: '🎵 صدا',
      voice: '🎤 ویس',
      video_note: '⭕️ ویدیوپیام',
      sticker: '🏷 استیکر',
    }[kind] || '📦 فایل'
  );
}

/** آیا پیام بخشی از یک آلبوم است؟ */
export function albumGroupId(message) {
  return message?.media_group_id ? String(message.media_group_id) : null;
}
