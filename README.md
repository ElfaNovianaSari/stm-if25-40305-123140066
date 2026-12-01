# STM IF25-40305

Repositori tugas mata kuliah **IF25-40305 Sistem Teknologi Multimedia**.

| | |
|---|---|
| **Nama** | Elfa Noviana Sari |
| **NIM** | 123140066 |
| **Mata Kuliah** | IF25-40305 Sistem Teknologi Multimedia |
| **Repositori** | `stm-if25-40305-123140066` |

---

## Daftar Tugas

| Pertemuan | Topik | Folder | Status |
|:---:|---|---|:---:|
| 02 | Analisis Sinyal Suara & Noise Statis | [`02_audio_noise_statis/`](02_audio_noise_statis/) | Selesai |
| 03 | Respiratory Tracking dari Gerak Bahu | [`03_respiratory_tracking/`](03_respiratory_tracking/) | Selesai |

**Demo web Tugas 3:** <https://elfanovianasari.github.io/stm-if25-40305-123140066/03_respiratory_tracking/>

---

## Struktur Repositori

```
stm-if25-40305-123140066/
├── README.md                          # Halaman ini (profil + daftar tugas)
├── requirements.txt                   # Dependensi Python untuk Tugas 2 (audio)
├── .gitignore
├── .github/
│   └── workflows/
│       └── deploy-pages.yml           # Build & deploy web Tugas 3 ke GitHub Pages
│
├── 02_audio_noise_statis/             # Tugas 2
│   ├── tugas_audio_noise_statis.ipynb        # Notebook lengkap (sudah dieksekusi)
│   ├── tugas_02_audio_noise_statis_123140066.pdf  # Ekspor PDF notebook
│   ├── audio_original.wav                    # Rekaman asli (48 kHz)
│   ├── audio_downsampled_naive_8k.wav        # Downsample naive → 8 kHz (tanpa filter)
│   ├── audio_downsampled_clean_8k.wav        # Resampling terfilter → 8 kHz
│   ├── audio_downsampled_naive_5k.wav        # Downsample naive → 5 kHz (tanpa filter)
│   ├── audio_downsampled_clean_5k.wav        # Resampling terfilter → 5 kHz
│   └── README.md                             # Catatan perangkat & sumber noise
│
└── 03_respiratory_tracking/           # Tugas 3
    ├── README.md                      # Dokumentasi lengkap pipeline & hasil uji
    ├── index.html
    ├── package.json
    ├── vite.config.js
    ├── backend/                       # Versi lokal Python (webcam)
    │   ├── config.py                  # Semua parameter
    │   ├── method_a.py                # Metode A: Haar + ROI bahu + optical flow
    │   ├── method_b.py                # Metode B: MediaPipe Pose (landmark 11 & 12)
    │   ├── signal_proc.py             # Pengolahan sinyal + estimasi laju napas
    │   ├── run_local.py               # Program uji lokal
    │   └── requirements.txt
    ├── src/                           # Versi web (React + Vite)
    │   ├── params.js                  # Parameter (sama dengan backend/config.py)
    │   ├── methods/                   # Metode A & B
    │   ├── workers/                   # Web Worker Metode A
    │   ├── signal/                    # Port pengolahan sinyal ke JavaScript
    │   ├── components/                # Grafik, pemandu napas, overlay
    │   └── App.jsx
    ├── public/                        # Model pose, Haar cascade, OpenCV.js (tanpa CDN)
    ├── scripts/                       # Penyalin file WASM MediaPipe saat build
    └── img/                           # Diagram pipeline & screenshot
```

Folder `node_modules/` dan `dist/` di Tugas 3 tidak di-commit (lihat `03_respiratory_tracking/.gitignore`).

---

## Menyiapkan Environment

### Tugas 2 — Notebook audio

Butuh **Python 3.13** dan [`uv`](https://docs.astral.sh/uv/).

```bash
# 1. Buat virtual environment di root repositori
uv venv --python 3.13

# 2. Pasang seluruh dependensi audio
uv pip install -r requirements.txt

# 3. (Opsional) daftarkan kernel Jupyter
.venv/Scripts/python.exe -m ipykernel install --user \
    --name audio-noise --display-name "Python (audio-noise)"
```

Aktivasi shell:

| Shell | Perintah |
|---|---|
| PowerShell | `.venv\Scripts\Activate.ps1` |
| CMD | `.venv\Scripts\activate.bat` |
| Git Bash | `source .venv/Scripts/activate` |

Menjalankan notebook:

```bash
.venv/Scripts/python.exe -m jupyter lab
```

Lalu pilih kernel **Python (audio-noise)**. `requirements.txt` di root hanya dipakai oleh Tugas 2; Tugas 3 punya dependensi terpisah.

### Tugas 3 — Versi web

Butuh **Node.js 22** dan npm.

```bash
cd 03_respiratory_tracking
npm install
npm run dev        # buka http://localhost:5173
```

Versi web juga bisa langsung dipakai lewat GitHub Pages:

<https://elfanovianasari.github.io/stm-if25-40305-123140066/03_respiratory_tracking/>

Setiap push ke `main` yang mengubah folder `03_respiratory_tracking/` akan otomatis di-build dan diterbitkan oleh workflow [`deploy-pages.yml`](.github/workflows/deploy-pages.yml).

### Tugas 3 — Backend lokal (Python)

Butuh **Python 3.12** dan webcam.

```bash
cd 03_respiratory_tracking/backend
python -m venv .venv
.venv\Scripts\activate            # Windows (Linux/Mac: source .venv/bin/activate)
pip install -r requirements.txt
python run_local.py
```

Detail fitur, pipeline, pilihan parameter, dan hasil uji Tugas 3 ada di [`03_respiratory_tracking/README.md`](03_respiratory_tracking/README.md).
