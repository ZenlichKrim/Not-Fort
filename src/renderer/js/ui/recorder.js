/**
 * Recorder — voice notes and screen/webcam records without any server.
 * Audio: MediaRecorder → webm → stored as an asset → media node.
 */
import { openDialog, toast } from './dialogs.js';

export function openRecorder(editor) {
  let recorder = null;
  let chunks = [];
  let stream = null;
  let mode = 'audio';
  let startedAt = 0;
  let meterRAF = 0;
  let dlg;

  dlg = openDialog({
    title: 'Запись',
    className: 'recorder-dialog',
    body: `
      <div class="rec-tabs">
        <button class="rec-tab active" data-mode="audio">🎙 Голос</button>
        <button class="rec-tab" data-mode="screen">🖥 Экран</button>
        <button class="rec-tab" data-mode="camera">📹 Камера</button>
      </div>
      <div class="rec-stage">
        <div class="rec-timer"><span class="rec-dot"></span><span class="rec-time">00:00</span></div>
        <div class="rec-meter"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <video class="rec-preview" muted playsinline></video>
        <div class="rec-hint">Запись остаётся только на этом компьютере</div>
      </div>`,
    footer: `<button class="btn ghost nf-cancel">Закрыть</button><button class="btn primary rec-start">● Начать запись</button>`,
    onMount(modal, api) {
      const timer = modal.querySelector('.rec-time');
      const startBtn = modal.querySelector('.rec-start');
      const preview = modal.querySelector('.rec-preview');
      const meterBars = [...modal.querySelectorAll('.rec-meter i')];

      modal.querySelectorAll('.rec-tab').forEach(t => t.addEventListener('click', () => {
        if (recorder) return;
        mode = t.dataset.mode;
        modal.querySelectorAll('.rec-tab').forEach(x => x.classList.toggle('active', x === t));
      }));

      const tick = () => {
        const s = Math.floor((Date.now() - startedAt) / 1000);
        timer.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      };

      const meter = (analyser) => {
        const data = new Uint8Array(analyser.frequencyBinCount);
        const loop = () => {
          analyser.getByteFrequencyData(data);
          meterBars.forEach((b, i) => {
            const v = data[Math.floor(i * (data.length / meterBars.length))] / 255;
            b.style.height = (3 + v * 22) + 'px';
          });
          meterRAF = requestAnimationFrame(loop);
        };
        loop();
      };

      startBtn.addEventListener('click', async () => {
        if (recorder) {
          recorder.stop();
          return;
        }
        try {
          if (mode === 'audio') {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          } else if (mode === 'screen') {
            stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
            preview.srcObject = stream;
            preview.hidden = false;
            preview.play();
          } else {
            stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: true });
            preview.srcObject = stream;
            preview.hidden = false;
            preview.play();
          }
        } catch (e) {
          toast('Нет доступа к ' + (mode === 'screen' ? 'экрану' : 'микрофону/камере'), { kind: 'danger' });
          return;
        }
        chunks = [];
        const mime = mode === 'audio' ? 'audio/webm' : 'video/webm';
        recorder = new MediaRecorder(stream, { mimeType: mime });
        recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = saveBlob;
        recorder.start(250);
        startedAt = Date.now();
        startBtn.textContent = '■ Остановить';
        startBtn.classList.add('recording');
        tick();
        const interval = setInterval(tick, 500);
        modal._tickInterval = interval;
        if (mode === 'audio') {
          const ctx = new AudioContext();
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          meter(analyser);
        }
      });

      modal.querySelector('.nf-cancel').addEventListener('click', () => {
        if (recorder && recorder.state === 'recording') recorder.stop();
        api.close(null);
      });

      async function saveBlob() {
        clearInterval(modal._tickInterval);
        cancelAnimationFrame(meterRAF);
        const blob = new Blob(chunks, { type: mode === 'audio' ? 'audio/webm' : 'video/webm' });
        stream?.getTracks().forEach(t => t.stop());
        const ext = 'webm';
        let saved;
        if (window.notfort) {
          const buf = new Uint8Array(await blob.arrayBuffer());
          saved = await window.notfort.assets.save(buf, ext, mode === 'audio' ? 'запись' : 'запись-экрана');
        } else {
          saved = { name: URL.createObjectURL(blob) };
        }
        const kind = mode === 'audio' ? 'audio' : 'video';
        editor.chain().focus().insertContent({
          type: 'media',
          attrs: { src: window.notfort ? saved.name : saved.name, kind, name: `${mode === 'audio' ? 'Голосовая заметка' : 'Запись'} ${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` }
        }).run();
        modal.querySelector('.rec-hint').textContent = 'Готово — запись вставлена в заметку';
        modal.querySelector('.rec-preview').hidden = true;
        recorder = null;
        startBtn.textContent = '● Начать запись';
        startBtn.classList.remove('recording');
        preview.srcObject = null;
        toast('Запись добавлена в заметку');
      }
    }
  });
  return dlg;
}
