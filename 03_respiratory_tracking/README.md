<div align="center">

# Respiratory Tracking dari Gerak Bahu

**Tugas 3 · IF25-40305 Sistem Teknologi Multimedia**

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![OpenCV.js](https://img.shields.io/badge/OpenCV.js-4.x-5C3EE8?logo=opencv&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-Pose-0097A7)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Deploy](https://img.shields.io/badge/deploy-GitHub%20Pages-222?logo=github)

[**Coba Aplikasi**](https://elfanovianasari.github.io/stm-if25-40305-123140066/03_respiratory_tracking/) · [**Rancangan Pipeline**](#rancangan-pipeline)

</div>

---

Aplikasi webcam yang melacak gerak naik-turun bahu saat bernapas, mengubahnya menjadi sinyal napas, lalu menghitung **laju napas (napas/menit)** secara real-time.

<p align="center"><img src="img/sebelum_sesudah.jpeg" alt="Sinyal napas sebelum dan sesudah preprocessing" width="720"></p>

## Fitur

- **Dua metode tracking:** Metode A (klasik, tanpa deep learning) dan Metode B (pose, MediaPipe).
- **Pipeline sinyal yang sama** untuk kedua metode, sehingga perbandingannya adil.
- **Quality gate:** angka ditahan dan diberi status saat ada gerakan, bahu tidak terlihat, atau sinyal tidak stabil.
- **Grafik real-time** sinyal mentah dan sinyal terfilter beserta puncak napas yang terdeteksi.
- **Pembanding sebelum vs sesudah preprocessing** dari data yang sama.
- **Pemandu napas** 6 / 12 / 20 / 30 napas/menit untuk menguji napas lambat sampai cepat.
- **Rekaman CSV** (angka saja, tanpa video).
- **Tanpa server dan tanpa instalasi:** cukup buka link di browser laptop atau HP.

| | |
|---|---|
| **Metode terbaik** | A · Klasik (MAE 0,0 napas/menit) |
| **MAE uji mandiri** | A: 0,0 · B: 1,0 napas/menit |

## Daftar Isi

1. [Cara Menjalankan](#cara-menjalankan)
2. [Rancangan Pipeline](#rancangan-pipeline)
3. [Metode A dan Metode B](#metode-a-dan-metode-b)
4. [Pilihan Parameter](#pilihan-parameter)
5. [Hasil Uji Mandiri](#hasil-uji-mandiri)
6. [Perbandingan Metode dan Preprocessing](#perbandingan-metode-dan-preprocessing)
7. [Kesimpulan](#kesimpulan)
8. [Keterbatasan](#keterbatasan)
9. [Privasi](#privasi)
10. [Penggunaan AI](#penggunaan-ai)
11. [Referensi](#referensi)

---

## Cara Menjalankan

### Versi web

Buka https://elfanovianasari.github.io/stm-if25-40305-123140066/03_respiratory_tracking/ di Chrome atau Edge (laptop maupun HP, tanpa login).

1. Klik **Mulai Kamera**, lalu izinkan akses kamera.
2. Duduk tegak ±60–100 cm dari kamera. Kedua bahu dan wajah harus terlihat, dengan cahaya dari depan.
3. Pilih **A · Klasik** atau **B · Pose** di bagian **Metode**. Sinyal di-reset setiap kali metode diganti.
4. Diam dan bernapas biasa. **Laju napas** muncul setelah ±15 detik.
5. Opsional: nyalakan **Pemandu napas** dan ikuti aba-aba TARIK / BUANG.

| Bagian layar | Isi |
|---|---|
| Laju napas | Hasil akhir (napas/menit) dan status kualitas sinyal |
| Tanpa preprocessing | Laju napas dari data yang sama tanpa motion gate, detrend, dan band-pass |
| FPS proses / Waktu proses | Kecepatan pemrosesan di perangkat yang dipakai |
| Sumber | Asal angka: interval puncak atau FFT |
| Grafik | Sinyal mentah dan terfilter beserta puncak napas |
| Reset / CSV | Mengosongkan sinyal / mengunduh rekaman angka |
| Pengaturan lanjutan (A) | Cari ulang bahu dan geser ROI manual (biasanya tidak perlu karena ROI dikalibrasi ulang otomatis) |

Saat pertama dibuka, Metode A mengunduh OpenCV.js (±10 MB) sehingga perlu beberapa detik sebelum siap. Seluruh pemrosesan berjalan di browser tanpa server. Pipeline web adalah terjemahan langsung dari kode Python di `backend/` dan menghasilkan pengolahan sinyal yang identik (diuji pada 60 sinyal uji, selisih ±10⁻¹³).

Menjalankan versi web secara lokal (butuh Node.js):

```bash
cd 03_respiratory_tracking
npm install
npm run dev        # buka http://localhost:5173
```

**Deploy:** setiap push ke `main` yang mengubah folder ini otomatis di-build dan diterbitkan ke GitHub Pages oleh workflow [`deploy-pages.yml`](../.github/workflows/deploy-pages.yml).

### Versi lokal (Python)

Butuh Python 3.12 dan webcam.

```bash
cd 03_respiratory_tracking/backend
python -m venv .venv
.venv\Scripts\activate            # Windows (Linux/Mac: source .venv/bin/activate)
pip install -r requirements.txt
python run_local.py
```

| Tombol | Fungsi |
|---|---|
| `A` / `B` | Pilih Metode A (klasik) / Metode B (pose) |
| `C` | Kalibrasi ulang ROI Metode A |
| `I` `K` `J` `L` | Geser ROI Metode A (atas, bawah, dalam, luar) |
| `1` `2` `3` `4` | Pemandu napas 6 / 12 / 20 / 30 napas/menit (`0` = mati) |
| `Spasi` | Hitung manual: tekan setiap kali menarik napas |
| `P` | Simpan screenshot (video + grafik) ke `img/` |
| `R` | Reset sinyal |
| `S` | Simpan rekaman angka ke CSV (`data/`) |
| `F` | Fullscreen |
| `Q` / `Esc` | Keluar |

### Struktur folder

```
03_respiratory_tracking/
├── backend/
│   ├── config.py        semua parameter
│   ├── method_a.py      Metode A: Haar -> ROI bahu -> CLAHE + blur -> optical flow
│   ├── method_b.py      Metode B: MediaPipe Pose, landmark 11 & 12
│   ├── signal_proc.py   pengolahan sinyal + estimasi laju napas
│   └── run_local.py     program uji lokal (webcam)
├── src/                 versi web (React)
│   ├── params.js        parameter (sama dengan backend/config.py)
│   ├── methods/         Metode A dan Metode B
│   ├── workers/         Web Worker untuk Metode A (agar UI tidak macet)
│   ├── signal/          pengolahan sinyal + estimasi laju napas (port dari signal_proc.py)
│   ├── components/      grafik, pemandu napas, overlay
│   └── App.jsx          tampilan dashboard
├── public/              model pose, Haar cascade, OpenCV.js (disajikan sendiri, tanpa CDN)
├── scripts/             menyalin file WASM MediaPipe saat build
└── img/                 diagram pipeline dan screenshot
```

---

## Rancangan Pipeline

### Prinsip

Setiap langkah dipilih untuk melawan satu gangguan pada sinyal napas. Gerak bahu saat bernapas hanya beberapa milimeter (±1–3 piksel di kamera) dengan frekuensi 6–30 kali per menit, sehingga mudah tertutup oleh gangguan berikut:

| Gangguan | Bentuknya di sinyal |
|---|---|
| Badan goyang atau bergeser | Gerak besar yang ikut terbaca sebagai napas |
| Badan merosot pelan-pelan, tracker drift | Garis dasar sinyal miring |
| Jitter tracker, noise kamera | Getaran cepat dan kecil, puncak palsu |
| Cahaya berubah | Fitur hilang, tracking putus |
| Jarak ke kamera berbeda | Amplitudo berbeda tiap orang |
| FPS tidak konstan | Jarak waktu antar sampel tidak rata |

### Diagram

<p align="center"><img src="img/pipeline.jpeg" alt="Diagram pipeline respiratory tracking" width="720"></p>

Semua langkah setelah "sinyal mentah" **sama persis** untuk kedua metode, sehingga perbedaan hasil A dan B hanya berasal dari cara tracking.

### Alasan tiap langkah

| Langkah | Yang dilakukan | Alasan | Jika dihapus |
|---|---|---|---|
| Haar sekali (A) | Deteksi wajah hingga stabil 5 frame, lalu ROI dikunci | Kotak Haar bergetar beberapa piksel tiap frame, lebih besar dari gerak napas | ROI ikut bergetar, muncul napas palsu |
| ROI di garis bahu (A) | Kotak menempel di batas bahu dan background | Tepi horizontal paling jelas terlihat naik-turun | Pada baju polos titik fitur sedikit, gerak sulit diukur |
| CLAHE (A) | Meratakan kontras lokal | Fitur tetap terlihat saat cahaya redup atau berubah | Tracking putus saat cahaya redup |
| Blur 5×5 (A) | Gaussian blur pada ROI | Meredam noise kamera yang membuat titik bergetar | Sinyal kasar, puncak palsu |
| Optical flow vertikal (A) | Mengukur pergeseran piksel arah atas-bawah saja | Gerak napas bersifat vertikal; gerak samping biasanya goyang badan | Tidak ada sinyal, atau goyang samping ikut terhitung |
| Trimmed mean (A) | Rata-rata tanpa 10% nilai ekstrem | Background diam hanya mengecilkan amplitudo; median bisa menjadi 0 | Median: sinyal bisa hilang. Mean biasa: outlier ikut masuk |
| Integrasi (A) | Menjumlahkan gerak per frame | Optical flow mengukur kecepatan, sedangkan yang dibutuhkan posisi | Grafik bergeser fase (laju sama, tetapi sulit dibaca) |
| Landmark 11 & 12 (B) | Posisi bahu dari model pose | Tahan terhadap cahaya dan pakaian | Tidak ada sinyal |
| Gabung kiri + kanan | Rata-rata dua bahu | Noise acak tiap sisi saling meredam; cadangan jika satu sisi tertutup | Sinyal lebih noisy |
| Balik tanda | Dikali −1 | Sumbu y gambar mengarah ke bawah; agar tarik napas = grafik naik | Grafik terbalik (laju sama) |
| Resample 10 Hz | Interpolasi ke jarak waktu rata | Filter dan FFT butuh sampling rata; 10 Hz > 2 × 0,7 Hz (Nyquist) | Frekuensi yang dihitung salah |
| Motion gate | Lonjakan kecepatan > 3 × SD (robust) ditandai lalu ditambal | Gerak badan bukan napas; lebih baik menahan angka daripada salah | Angka ngawur saat bergerak |
| Detrend | Membuang tren garis lurus | Mengurangi efek tepi filter dan drift (terutama Metode A) | Puncak palsu di ujung jendela |
| Band-pass 0,1–0,7 Hz | Butterworth orde 2, maju-mundur (zero-phase) | Rentang napas manusia 6–42 kali/menit | Drift dan getaran terhitung sebagai napas |
| z-score | (sinyal − rata-rata) / SD | Ambang puncak berlaku untuk semua orang dan jarak | Ambang tidak cocok untuk orang/jarak lain |
| Interval antar puncak | 60 / median jarak puncak | Resolusi halus | Hanya FFT: resolusi kasar (3 napas/menit) |
| FFT | Frekuensi dengan daya terbesar | Pemeriksa silang; tetap bekerja saat napas lambat | Estimasi meragukan tidak terdeteksi |
| Aturan gabungan + status | Puncak dan FFT harus sepakat (≤ 3), kualitas FFT ≥ 0,6 | Mencegah angka ngawur saat sinyal buruk | Angka acak tetap tampil |
| Median 5 estimasi | Menghaluskan angka yang tampil | Angka tidak loncat-loncat | Angka berkedip naik-turun |

### Aturan gabungan

| Kondisi | Keputusan |
|---|---|
| Data < 15 detik | Belum ada angka ("Mengumpulkan data") |
| Bahu hilang > 30% jendela | Angka ditahan ("Bahu sering hilang") |
| Gerakan > 20% jendela | Angka ditahan ("Gerakan terdeteksi") |
| Kualitas FFT < 0,6 | Angka ditahan ("Sinyal tidak stabil") |
| Puncak < 3 (napas lambat) | Pakai hasil FFT |
| Selisih puncak vs FFT ≤ 3 | Pakai hasil interval puncak |
| Selisih > 3 | Angka ditahan ("Sinyal tidak stabil") |

---

## Metode A dan Metode B

| | Metode A (klasik) | Metode B (pose) |
|---|---|---|
| Prinsip | Deteksi sekali (Haar), lalu **melacak** pergeseran piksel | **Mendeteksi ulang** posisi bahu di setiap frame |
| Yang diukur | Pergeseran antar frame (kecepatan), dijumlahkan menjadi posisi | Posisi bahu langsung |
| Dasar | Pola tekstur piksel | Model yang mengenali bentuk tubuh |
| Preprocessing citra | Perlu (grayscale, CLAHE, blur) | Tidak perlu |
| Noise dominan | Drift (error kecil ikut terjumlah) | Jitter (tebakan bergetar di sekitar posisi asli) |
| Gagal saat | Cahaya berubah, baju polos/kontras rendah, gerak besar | Bahu tertutup |

---

## Pilihan Parameter

Semua parameter ada di [`backend/config.py`](backend/config.py) (Python) dan [`src/params.js`](src/params.js) (web) dengan nilai yang sama.

| Parameter | Nilai | Alasan |
|---|---|---|
| Resample | 10 Hz | Jauh di atas Nyquist (2 × 0,7 Hz) dan cukup ringan |
| Band-pass | 0,1–0,7 Hz, Butterworth orde 2 | Rentang napas 6–42 kali/menit |
| Jendela analisis | 20 detik, update tiap 1 detik | Memuat minimal 2 siklus napas lambat (6/menit); lebih panjang berarti respons lebih lambat |
| Jarak minimal antar puncak | 1,5 detik | Batas atas 40 napas/menit |
| Prominence puncak | 1,0 (z-score) | Napas bersih ±2,8; riak noise jauh di bawahnya (uji sintetis: 0,5 membuat napas 6/menit terbaca 12,8) |
| Kualitas FFT minimum | 0,6 | Uji sintetis: napas ≥ 0,82, noise median 0,42 |
| Motion gate | 3 × SD robust, sinyal dihaluskan 0,5 detik | Tanpa penghalusan, noise tracking terbaca sebagai gerakan |
| Median tampilan | 5 estimasi | Angka stabil tanpa terlalu lambat |
| ROI bahu (A) | Pusat 1,0 × tinggi wajah ke bawah dan 1,0 × lebar wajah ke samping; ukuran 1,2 × 0,6 wajah | Relatif terhadap wajah, sehingga tetap pas di garis bahu pada jarak kamera berbeda; kotak pendek agar berisi tepi bahu, bukan dada atau background |
| CLAHE (A) | clipLimit 2,0, tile 8×8 | Meratakan kontras agar titik fitur tetap terdeteksi saat cahaya berubah |
| Tracker (A) | Lucas-Kanade | Ringan (±3 ms/frame); Farneback ±26 ms/frame dengan hasil serupa |
| Agregasi (A) | Trimmed mean 10% | Background diam tidak membuat sinyal hilang (median bisa menjadi 0) |
| Model pose (B) | `pose_landmarker_full` | Jitter landmark lebih kecil dari `lite` (0,99 vs 1,38 px) dan masih real-time (±32 ms/frame) |
| Visibility minimum (B) | 0,5 | Di bawah nilai ini landmark dianggap tidak terlihat |

---

## Hasil Uji Mandiri

**Cara uji:** aplikasi web dibuka di laptop dengan jarak kamera ±80 cm dan posisi duduk tegak. Untuk setiap tempo, pemandu napas dinyalakan dan diikuti selama ±1 menit. Pada saat yang sama, tarikan napas dihitung manual dengan stopwatch selama 60 detik sebagai acuan. Setelah 60 detik, angka **Laju napas** (dengan preprocessing) dan **Tanpa preprocessing** dicatat. Prosedur yang sama diulang untuk Metode A dan B.

**Error** = |angka aplikasi − manual|. **MAE** = rata-rata error.

Pengujian baru mencakup dua tempo (12 dan 20 napas/menit), masing-masing satu kali pengukuran 60 detik per metode.

| Tempo (napas/menit) | Manual | Metode A | Error A | Metode B | Error B |
|---|---|---|---|---|---|
| 12 | 12 | 12 | 0 | 13 | 1 |
| 20 | 20 | 20 | 0 | 21 | 1 |
| **MAE** | | | **0,0** | | **1,0** |

Metode A tepat pada kedua tempo, sedangkan Metode B terbaca 1 napas/menit lebih tinggi. Kemungkinan penyebabnya adalah puncak palsu tambahan di jendela analisis yang memperpendek interval antar puncak. Angka ini berasal dari sesi uji yang sama dengan tabel di bagian berikutnya.

---

## Perbandingan Metode dan Preprocessing

### Sebelum vs sesudah preprocessing

Aplikasi menghitung laju napas dua kali dari data yang **sama**: tanpa preprocessing dan dengan preprocessing (motion gate + detrend + band-pass). Keduanya tampil bersamaan di layar (**Laju napas** dan **Tanpa preprocessing**), sehingga selisihnya hanya berasal dari preprocessing, bukan dari rekaman yang berbeda.

Gambar di bawah memperlihatkan **sinyal mentah** (atas) dan **sinyal setelah preprocessing** (bawah) dari rekaman yang sama. Sinyal mentah masih naik-turun tidak teratur karena drift dan jitter, sedangkan sinyal terfilter berbentuk gelombang rapi dengan satu puncak per tarikan napas.

<p align="center"><img src="img/sebelum_sesudah.jpeg" alt="Sinyal mentah dan sinyal terfilter" width="760"></p>

Nilai pada tabel dibaca dari layar pada rekaman yang sama.

| Tempo (napas/menit) | Manual | A tanpa prepro | A dengan prepro | B tanpa prepro | B dengan prepro |
|---|---|---|---|---|---|
| 12 | 12 | 11,9 | 12 | 28 | 13 |
| 20 | 20 | 21 | 20 | 32 | 21 |
| **MAE** | | **0,55** | **0,0** | **14,0** | **1,0** |

Pada Metode A, preprocessing hanya memperbaiki sedikit (MAE 0,55 menjadi 0,0) karena posisi bahu hasil integrasi optical flow sudah cukup stabil. Pada Metode B, tanpa preprocessing angkanya jauh terlalu tinggi (28 dan 32 napas/menit): drift dan jitter landmark menambah puncak palsu sehingga laju yang terbaca hampir dua kali lipat dari hitungan manual. Setelah motion gate, detrend, dan band-pass, MAE turun dari 14,0 menjadi 1,0. Selisih 1 napas/menit yang tersisa kemungkinan berasal dari puncak palsu yang masih lolos.

---

## Kesimpulan

1. **Metode terbaik adalah Metode A (klasik)** dengan MAE 0,0 napas/menit, sedangkan Metode B 1,0 napas/menit. Metode B konsisten terbaca 1 napas/menit lebih tinggi karena jitter landmark masih menyisakan puncak palsu. Metode A unggul di sini karena integrasi optical flow di ROI bahu menghasilkan sinyal yang lebih halus.
2. **Preprocessing sangat diperlukan, terutama untuk Metode B.** MAE Metode B turun dari 14,0 menjadi 1,0 napas/menit, dan Metode A dari 0,55 menjadi 0,0. Tanpa preprocessing, Metode B membaca 28 dan 32 napas/menit pada tempo manual 12 dan 20, yang berarti angkanya berasal dari drift dan puncak palsu, bukan dari napas.
3. **Metode B lebih tahan terhadap kondisi citra** (cahaya redup, baju polos) karena memakai model pose, tetapi sangat bergantung pada filtering. Metode A lebih ringan dan akurat pada kondisi normal, namun dapat gagal saat kontras rendah atau gerakan besar. Pengujian baru mencakup dua tempo dengan satu pengukuran per kondisi, sehingga angka MAE di atas hanya indikasi awal, bukan hasil statistik yang kuat.

---

## Keterbatasan

- Baju yang warnanya mirip background menyulitkan Metode A (titik fitur sedikit).
- Bersandar ke kursi meredam gerak bahu.
- Cahaya sangat redup dan gerakan besar membuat angka ditahan.
- Kalibrasi Haar gagal jika wajah miring atau tertutup.
- Respons terhadap perubahan laju napas tertunda ±10–15 detik (jendela 20 detik + median 5).
- Berbicara mengganggu gerak bahu.
- Versi web: pemuatan awal Metode A butuh beberapa detik (OpenCV.js ±10 MB). Pada laptop atau HP yang lemah, FPS proses turun sehingga sinyal lebih kasar dan napas cepat (30/menit) lebih sulit terbaca.
- Kamera depan/belakang HP dan browser lama (non-Chromium) belum diuji menyeluruh.

---

## Privasi

- **Tidak ada server.** Semua frame kamera diproses langsung di browser (OpenCV.js dan MediaPipe berjalan lokal). Tidak ada frame atau video yang dikirim ke mana pun.
- **Tidak ada video yang disimpan.** Frame hanya berada di memori selama diproses, lalu dibuang.
- Model dan library (OpenCV.js, model pose, Haar cascade) disajikan dari repositori ini, tanpa CDN pihak ketiga.
- Satu-satunya data yang bisa disimpan adalah **angka** (waktu, posisi bahu, sinyal, laju napas) lewat tombol **CSV**, dan hanya jika pengguna menekannya sendiri. File tersimpan di komputer pengguna, bukan dikirim ke server.

---

## Penggunaan AI

AI dipakai untuk menulis kode antarmuka React, menyambungkan OpenCV.js (Web Worker) dan MediaPipe di browser, memport pengolahan sinyal dari Python (scipy) ke JavaScript beserta uji kesamaannya, menyusun workflow GitHub Pages, debugging, mencari dan merangkum paper referensi.

Rancangan pipeline dan alasan tiap langkah, pemilihan Metode A dan B, pemilihan dan pengecekan parameter, uji mandiri, analisis hasil, dan kesimpulan dikerjakan serta diputuskan sendiri. Seluruh kode hasil bantuan AI sudah dibaca, dijalankan, dan diuji sendiri.

---

## Referensi

- Liu, C. et al. (2017). *Noncontact spirometry with a webcam.* J Biomed Opt. [doi:10.1117/1.JBO.22.5.057002](https://doi.org/10.1117/1.JBO.22.5.057002)
- Massaroni, C. et al. (2019). *Non-Contact Monitoring of Breathing Pattern and Respiratory Rate via RGB Signal Measurement.* Sensors. [doi:10.3390/s19122758](https://doi.org/10.3390/s19122758)
- Romano, C. et al. (2021). *Non-Contact Respiratory Monitoring Using an RGB Camera for Real-World Applications.* Sensors. [doi:10.3390/s21155126](https://doi.org/10.3390/s21155126)
- Wang, W. & den Brinker, A. C. (2022). *Algorithmic insights of camera-based respiratory motion extraction.* Physiol. Meas. [doi:10.1088/1361-6579/ac5b49](https://doi.org/10.1088/1361-6579/ac5b49)
- Maxwell, R. et al. (2023). *Non-Contact Breathing Rate Detection Using Optical Flow.* IMVIP. [arXiv:2311.08426](https://arxiv.org/abs/2311.08426)
- Nguyen, N. et al. (2025). *Quality-Aware Framework for Video-Derived Respiratory Signals.* [arXiv:2512.14093](https://arxiv.org/abs/2512.14093)