(() => {
  const $ = (id) => document.getElementById(id);
  const home = $('toolboxHome');
  const work = $('toolboxWork');
  const panel = $('tbSettings');
  const fileInput = $('tbFile');
  const preview = $('tbPreview');
  const status = $('tbStatus');
  const action = $('tbRun');
  const state = { tool: null, file: null, image: null, imageUrl: null };

  const tools = {
    pdf: { title: 'PDF Compressor', detail: 'Reduce PDF file size', accept: 'application/pdf,.pdf' },
    resize: { title: 'Image Resizer', detail: 'Set exact dimensions', accept: 'image/*' },
    compress: { title: 'Image Compressor', detail: 'Reduce image file size', accept: 'image/*' }
  };

  function notice(message, kind = '') {
    status.textContent = message;
    status.className = 'tb-status' + (kind ? ' ' + kind : '');
  }
  function bytesLabel(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(2) + ' MB';
  }
  function releasePreview() {
    if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
    state.imageUrl = null;
    state.image = null;
    preview.removeAttribute('src');
    preview.classList.add('hidden');
    $('tbPreviewWrap').classList.add('hidden');
  }
  function openTool(id) {
    if (!tools[id]) return;
    state.tool = id;
    state.file = null;
    releasePreview();
    $('tbTitle').textContent = tools[id].title;
    $('tbDetail').textContent = tools[id].detail;
    $('tbSelected').textContent = 'No file selected';
    $('tbFileName').textContent = 'Choose a file from your device';
    $('tbFileArea').classList.remove('hidden');
    $('tbChooseAgain').classList.add('hidden');
    action.disabled = true;
    notice('Choose a file to get started.');
    home.classList.add('hidden');
    work.classList.remove('hidden');
    fileInput.accept = tools[id].accept;
    fileInput.value = '';
    renderSettings();
  }
  function renderSettings() {
    if (state.tool === 'pdf') {
      panel.innerHTML = '<label class="tb-label" for="tbPdfQuality">Compression level</label><select id="tbPdfQuality" class="tb-select"><option value="small">Smaller file · lower quality</option><option value="balanced" selected>Balanced</option><option value="best">Better quality · larger file</option></select><p class="tb-hint">PDF pages are rebuilt as compressed images. Text will no longer be selectable or searchable.</p>';
    } else if (state.tool === 'resize') {
      panel.innerHTML = '<div class="tb-fields"><label>Width (px)<input id="tbWidth" type="number" min="1" max="8000" inputmode="numeric"></label><label>Height (px)<input id="tbHeight" type="number" min="1" max="8000" inputmode="numeric"></label></div><label class="tb-check"><input id="tbLock" type="checkbox" checked> Keep aspect ratio</label>';
    } else {
      panel.innerHTML = '<label class="tb-label" for="tbQuality">Image quality <strong id="tbQualityValue">82%</strong></label><input id="tbQuality" class="tb-range" type="range" min="20" max="100" value="82"><label class="tb-label" for="tbFormat">Output format</label><select id="tbFormat" class="tb-select"><option value="image/jpeg">JPG</option><option value="image/webp">WebP</option><option value="image/png">PNG</option></select>';
      $('tbQuality').addEventListener('input', () => $('tbQualityValue').textContent = $('tbQuality').value + '%');
    }
  }
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be opened.')); };
      img.src = url;
    });
  }
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    state.file = file;
    $('tbSelected').textContent = file.name + ' · ' + bytesLabel(file.size);
    $('tbChooseAgain').textContent = 'Choose another file';
    action.disabled = false;
    if (state.tool === 'pdf') {
      $('tbFileName').textContent = file.name;
      notice('Ready to compress · original file will remain untouched.');
      return;
    }
    try {
      releasePreview();
      const loaded = await loadImage(file);
      state.image = loaded.img;
      state.imageUrl = loaded.url;
      preview.src = loaded.url;
      preview.classList.remove('hidden');
      $('tbPreviewWrap').classList.remove('hidden');
      $('tbFileArea').classList.add('hidden');
      $('tbChooseAgain').classList.remove('hidden');
      if (state.tool === 'resize') {
        $('tbWidth').value = loaded.img.naturalWidth;
        $('tbHeight').value = loaded.img.naturalHeight;
        $('tbWidth').addEventListener('input', () => {
          if ($('tbLock').checked && state.image) $('tbHeight').value = Math.max(1, Math.round(Number($('tbWidth').value) * state.image.naturalHeight / state.image.naturalWidth));
        });
        $('tbHeight').addEventListener('input', () => {
          if ($('tbLock').checked && state.image) $('tbWidth').value = Math.max(1, Math.round(Number($('tbHeight').value) * state.image.naturalWidth / state.image.naturalHeight));
        });
      } else {
        const preferred = file.type === 'image/png' ? 'image/webp' : (['image/jpeg', 'image/webp'].includes(file.type) ? file.type : 'image/jpeg');
        $('tbFormat').value = preferred;
      }
      notice('Ready · ' + loaded.img.naturalWidth + ' × ' + loaded.img.naturalHeight + ' px');
    } catch (error) {
      notice(error.message || 'Could not open this image.', 'error');
      action.disabled = true;
    }
  });

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the selected file.'));
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.readAsDataURL(file);
    });
  }
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not prepare the output file.'));
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.readAsDataURL(blob);
    });
  }
  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  async function saveBlob(blob, name) {
    const native = window.Capacitor?.Plugins?.Toolbox;
    if (native?.saveFile) {
      return native.saveFile({ base64: await blobToBase64(blob), fileName: name, mimeType: blob.type || 'application/octet-stream' });
    }
    downloadBlob(blob, name);
    return { saved: true, fileName: name, bytes: blob.size, folder: 'Browser Downloads', path: 'Browser-managed Downloads folder (exact location depends on browser settings)' };
  }
  function savedNotice(result, fallbackBytes) {
    const size = bytesLabel(result.bytes || fallbackBytes);
    const location = result.path || result.folder || 'Downloads';
    notice('Saved: ' + result.fileName + ' · ' + size + '\nLocation: ' + location, 'success');
  }
  function canvasBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('This image format could not be created.')), mime, quality));
  }
  function outputName(suffix, extension) {
    const stem = (state.file?.name || 'image').replace(/\.[^.]+$/, '').replace(/[^a-z0-9_-]/gi, '_');
    return stem + '-' + suffix + '.' + extension;
  }
  async function runTool() {
    if (!state.file) return;
    action.disabled = true;
    notice('Working on it…');
    try {
      if (state.tool === 'pdf') {
        const native = window.Capacitor?.Plugins?.Toolbox;
        if (!native?.compressPdf) throw new Error('PDF compression is available in the installed Android app.');
        const result = await native.compressPdf({ base64: await fileToBase64(state.file), fileName: state.file.name, quality: $('tbPdfQuality').value });
        const reduction = result.originalBytes > 0 ? Math.max(0, Math.round((1 - result.bytes / result.originalBytes) * 100)) : 0;
        savedNotice({ ...result, fileName: result.fileName + ' · ' + reduction + '% smaller' }, result.bytes);
      } else {
        const image = state.image;
        let width = image.naturalWidth, height = image.naturalHeight;
        let mime = ['image/jpeg', 'image/png', 'image/webp'].includes(state.file.type) ? state.file.type : 'image/jpeg';
        let quality = .92, suffix = 'resized';
        if (state.tool === 'resize') {
          width = Math.round(Number($('tbWidth').value));
          height = Math.round(Number($('tbHeight').value));
          if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 || width > 8000 || height > 8000) throw new Error('Enter dimensions between 1 and 8000 pixels.');
          suffix = 'resized';
        } else {
          mime = $('tbFormat').value;
          quality = Number($('tbQuality').value) / 100;
          suffix = 'compressed';
        }
        const extension = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const context = canvas.getContext('2d', { alpha: mime !== 'image/jpeg' });
        if (!context) throw new Error('Image processing is unavailable.');
        if (mime === 'image/jpeg') { context.fillStyle = '#fff'; context.fillRect(0, 0, width, height); }
        context.drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight, 0, 0, width, height);
        const blob = await canvasBlob(canvas, mime, quality);
        const result = await saveBlob(blob, outputName(suffix, extension));
        savedNotice(result, blob.size);
      }
    } catch (error) {
      notice(error?.message || 'Something went wrong. Your original file is unchanged.', 'error');
    } finally {
      action.disabled = false;
    }
  }

  document.querySelectorAll('[data-toolbox-tool]').forEach(button => button.addEventListener('click', () => openTool(button.dataset.toolboxTool)));
  $('tbChoose').addEventListener('click', () => fileInput.click());
  $('tbRun').addEventListener('click', runTool);
  $('tbBack').addEventListener('click', () => {
    work.classList.add('hidden');
    home.classList.remove('hidden');
    state.file = null;
    releasePreview();
    fileInput.value = '';
  });
  $('tbChooseAgain').addEventListener('click', () => fileInput.click());
  window.ToolboxApp = { open: () => { home.classList.remove('hidden'); work.classList.add('hidden'); } };
})();
