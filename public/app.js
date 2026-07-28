// Cher's Closet — front-end logic.
const state = {
  personFile: null,
  garmentFile: null,   // uploaded garment (File) OR null
  garmentPreset: null, // preset filename OR null
};

const CLOSET = [
  { file: 'yellow-plaid-jacket.svg', label: 'Iconic Plaid' },
  { file: 'red-slip-dress.svg', label: 'Red Slip' },
  { file: 'pink-cardigan.svg', label: 'Pink Knit' },
  { file: 'white-tee.svg', label: 'As If Tee' },
];

const LOADING_LINES = [
  'Rolling through the racks…',
  'Consulting the closet computer…',
  'Ugh, finding your vibe…',
  'Making it happen…',
];

const $ = (id) => document.getElementById(id);

// ---- Mode banner ----------------------------------------------------------
fetch('/api/config')
  .then((r) => r.json())
  .then((cfg) => {
    const b = $('modeBanner');
    b.hidden = false;
    if (cfg.mode === 'live') {
      let txt = '✨ Live AI try-on is ON (FASHN)';
      const g = cfg.guard;
      if (g && typeof g.remainingToday === 'number') {
        txt += ` — ${g.remainingToday}/${g.maxPerDay} left today`;
        if (typeof g.creditsRemaining === 'number') txt += ` · ${g.creditsRemaining} credits`;
      }
      b.textContent = txt;
      b.classList.add('live');
    } else {
      b.textContent = '🧪 Demo mode — add a FASHN API key for photoreal try-on';
    }
  })
  .catch(() => {});

// ---- Build the closet rail ------------------------------------------------
const rail = $('closetRail');
CLOSET.forEach((item) => {
  const el = document.createElement('div');
  el.className = 'hanger';
  el.setAttribute('role', 'option');
  el.dataset.file = item.file;
  el.innerHTML = `<img src="./closet/${item.file}" alt="${item.label}" /><span>${item.label}</span>`;
  el.addEventListener('click', () => selectPreset(item.file, el));
  rail.appendChild(el);
});

function selectPreset(file, el) {
  state.garmentPreset = file;
  state.garmentFile = null;
  // Clear an uploaded garment preview.
  $('garmentPreview').hidden = true;
  $('garmentInput').value = '';
  document.querySelectorAll('.hanger').forEach((h) => h.classList.remove('selected'));
  el.classList.add('selected');
  refreshButton();
}

// ---- File dropzones -------------------------------------------------------
function wireDrop(dropId, inputId, previewId, onPick) {
  const drop = $(dropId);
  const input = $(inputId);
  const preview = $(previewId);

  input.addEventListener('change', () => {
    if (input.files && input.files[0]) handleFile(input.files[0]);
  });
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('dragover');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('dragover');
    const f = e.dataTransfer.files?.[0];
    if (f) handleFile(f);
  });

  function handleFile(file) {
    if (!file.type.startsWith('image/')) {
      alert('That is not an image, silly. Pick a photo.');
      return;
    }
    const url = URL.createObjectURL(file);
    preview.src = url;
    preview.hidden = false;
    drop.querySelector('.dz-empty').style.display = 'none';
    onPick(file);
  }
}

wireDrop('personDrop', 'personInput', 'personPreview', (file) => {
  state.personFile = file;
  refreshButton();
});

wireDrop('garmentDrop', 'garmentInput', 'garmentPreview', (file) => {
  state.garmentFile = file;
  state.garmentPreset = null;
  document.querySelectorAll('.hanger').forEach((h) => h.classList.remove('selected'));
  refreshButton();
});

function refreshButton() {
  const ready = !!state.personFile && (!!state.garmentFile || !!state.garmentPreset);
  $('tryButton').disabled = !ready;
}

// ---- Run the try-on -------------------------------------------------------
let loadingTimer = null;

$('tryButton').addEventListener('click', runTryOn);
$('againBtn').addEventListener('click', resetResult);

async function runTryOn() {
  showLoading(true);

  const form = new FormData();
  form.append('person', state.personFile);
  if (state.garmentFile) {
    form.append('garment', state.garmentFile);
  } else if (state.garmentPreset) {
    form.append('garmentPreset', state.garmentPreset);
  }

  try {
    const res = await fetch('/api/tryon', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Try-on failed.');
    showResult(data.image, data.mode, data.notice);
  } catch (err) {
    showError(err.message || String(err));
  } finally {
    showLoading(false);
  }
}

function showLoading(on) {
  $('tryButton').disabled = on || !(state.personFile && (state.garmentFile || state.garmentPreset));
  $('resultPlaceholder').hidden = true;
  $('errorMsg').hidden = true;
  $('resultLoading').hidden = !on;
  if (on) {
    $('resultFigure').hidden = true;
    $('resultActions').hidden = true;
    let i = 0;
    $('loadingMsg').textContent = LOADING_LINES[0];
    loadingTimer = setInterval(() => {
      i = (i + 1) % LOADING_LINES.length;
      $('loadingMsg').textContent = LOADING_LINES[i];
    }, 1800);
  } else if (loadingTimer) {
    clearInterval(loadingTimer);
    loadingTimer = null;
  }
}

function showResult(dataUrl, mode, notice) {
  const img = $('resultImage');
  img.src = dataUrl;
  $('resultFigure').hidden = false;
  let caption =
    mode === 'live' ? 'Fresh off the AI runway 💅' : 'Demo preview — add an API key for the real thing';
  // A notice means the credit guard fell back to the mock this time.
  if (notice) caption = '🛡️ ' + notice + ' Showing a demo preview.';
  $('resultCaption').textContent = caption;
  $('resultPlaceholder').hidden = true;
  $('downloadLink').href = dataUrl;
  $('resultActions').hidden = false;
}

function showError(msg) {
  const e = $('errorMsg');
  e.textContent = 'Ugh — ' + msg;
  e.hidden = false;
  $('resultPlaceholder').hidden = true;
}

function resetResult() {
  $('resultFigure').hidden = true;
  $('resultActions').hidden = true;
  $('errorMsg').hidden = true;
  $('resultPlaceholder').hidden = false;
}
