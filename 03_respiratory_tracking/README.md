<!--
CATATAN UNTUK DIRI SENDIRI (tidak tampil di GitHub):
- Bagian "Rancangan Pipeline" WAJIB ditulis ulang dengan kata-kata sendiri sebelum submit.
- Semua yang bertanda TODO diisi setelah uji mandiri, eksperimen, deploy, dan video.
- Hapus komentar ini sebelum submit.
-->

<div align="center">

# Respiratory Tracking dari Gerak Bahu

**Tugas 3 · IF25-40305 Sistem Teknologi Multimedia · NIM 123140066**

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![OpenCV](https://img.shields.io/badge/OpenCV-4.14-5C3EE8?logo=opencv&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-Pose-0097A7)
![SciPy](https://img.shields.io/badge/SciPy-signal-8CAAE6?logo=scipy&logoColor=white)

[**Coba Aplikasi**](#) · [**Video Demo**](#) · [**Rancangan Pipeline**](#rancangan-pipeline)

<!-- TODO: ganti (#) di atas dengan URL deploy dan link video -->

</div>

---

Aplikasi webcam yang melacak gerak naik-turun bahu saat bernapas, mengubahnya menjadi sinyal napas, lalu menghitung **laju napas (napas/menit)** secara real-time.

<!-- TODO: screenshot aplikasi -->
<p align="center"><img src="img/TODO_screenshot.png" alt="Tampilan aplikasi" width="640"></p>

### Fitur

- **Dua metode tracking** yang bisa dipilih langsung: **Metode A (klasik)** tanpa model deep learning, dan **Metode B (pose)** dengan MediaPipe.
- **Pipeline sinyal yang sama** untuk kedua metode, sehingga perbandingannya adil.
- **Quality gate**: angka ditahan dan diberi status saat ada gerakan, bahu tidak terlihat, atau sinyal tidak stabil, supaya tidak muncul angka asal.
- **Grafik real-time** sinyal mentah dan sinyal terfilter, lengkap dengan puncak napas yang terdeteksi.
- **Pembanding sebelum vs sesudah**: laju napas tanpa preprocessing ikut ditampilkan dari data yang sama.
- **Rekaman CSV** (angka saja, tanpa video) dan screenshot untuk dokumentasi.

| | |
|---|---|
| **Metode terbaik** | TODO: diisi setelah eksperimen |
| **MAE uji mandiri** | TODO |

---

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

Buka TODO: URL deploy → klik **Mulai Kamera** → izinkan kamera → duduk tegak menghadap kamera → tunggu ±15 detik sampai angka muncul.

Semua pemrosesan berjalan di browser (OpenCV.js untuk Metode A, MediaPipe Tasks Vision untuk Metode B); tidak ada server. Pipeline web adalah terjemahan langsung dari kode Python di `backend/`, dengan hasil pengolahan sinyal yang identik (diuji pada 60 sinyal uji, selisih ±10⁻¹³).

Menjalankan versi web di komputer sendiri (butuh Node.js):

```bash
cd 03_respiratory_tracking
npm install
npm run dev        # buka http://localhost:5173
```

### Versi lokal (Python)

Butuh Python 3.12 dan webcam.

```bash
cd 03_respiratory_tracking/backend
python -m venv .venv
.venv\Scripts\activate            # Windows  (Linux/Mac: source .venv/bin/activate)
pip install -r requirements.txt
python run_local.py
```

| Tombol | Fungsi |
|---|---|
| `A` / `B` | Pilih Metode A (klasik) / Metode B (pose) |
| `C` | Kalibrasi ulang ROI Metode A |
| `I` `K` `J` `L` | Geser ROI Metode A (atas, bawah, dalam, luar) |
| `1` `2` `3` `4` | Pemandu napas di layar: 6 / 12 / 20 / 30 napas per menit (`0` = mati) |
| `Spasi` | Hitung manual: tekan setiap kali menarik napas |
| `P` | Simpan screenshot tampilan (video + grafik) ke `img/` |
| `R` | Reset sinyal |
| `S` | Simpan rekaman angka ke CSV (`data/`) |
| `F` | Fullscreen |
| `Q` / `Esc` | Keluar |

**Tips pengukuran:** jarak kamera ±60–100 cm, kedua bahu dan wajah terlihat, cahaya dari depan, diam selama pengukuran.

### Struktur folder

```
03_respiratory_tracking/
├── backend/
│   ├── config.py        semua parameter
│   ├── method_a.py      Metode A: Haar -> ROI bahu -> CLAHE + blur -> optical flow
│   ├── method_b.py      Metode B: MediaPipe Pose, landmark 11 & 12
│   ├── signal_proc.py   pengolahan sinyal + estimasi laju napas
│   └── run_local.py     program uji lokal (webcam)
├── public/              model pose, Haar cascade, OpenCV.js (disajikan sendiri, tanpa CDN)
├── src/                 versi web (React): params.js, methods/, signal/, components/
├── data/                rekaman CSV untuk eksperimen
└── img/                 grafik dan screenshot untuk README
```

---

## Rancangan Pipeline

<!-- TULIS ULANG BAGIAN INI DENGAN KATA-KATA SENDIRI. Poin di bawah hanya bahan. -->

### Prinsip

Setiap langkah dipilih untuk melawan satu gangguan tertentu pada sinyal napas. Gerak bahu saat bernapas hanya beberapa milimeter (±1–3 piksel di kamera), dengan frekuensi 6–30 kali per menit, sehingga mudah tertutup oleh gangguan berikut:

| Gangguan | Bentuknya di sinyal |
|---|---|
| Badan goyang atau bergeser | Gerak besar yang ikut terbaca sebagai napas |
| Badan pelan-pelan merosot, tracker drift | Garis dasar sinyal miring |
| Jitter tracker, noise kamera | Getaran cepat dan kecil, puncak palsu |
| Cahaya berubah | Fitur hilang, tracking putus |
| Jarak ke kamera berbeda | Amplitudo berbeda tiap orang |
| FPS tidak konstan | Jarak waktu antar sampel tidak rata |

### Diagram

<p align="center"><img src="img/pipeline.png" alt="Diagram pipeline respiratory tracking" width="720"></p>

<p align="center"><sub>Sumber diagram: <a href="img/pipeline.drawio">img/pipeline.drawio</a> (bisa dibuka dan diedit di draw.io)</sub></p>

Semua langkah setelah "sinyal mentah" **sama persis** untuk kedua metode, sehingga perbedaan hasil A vs B hanya berasal dari cara tracking-nya.

### Alasan tiap langkah

| Langkah | Apa yang dilakukan | Kenapa | Kalau dihapus |
|---|---|---|---|
| Haar sekali (A) | Deteksi wajah sampai stabil 5 frame, lalu ROI dikunci | Kotak Haar bergetar beberapa piksel tiap frame, lebih besar dari gerak napas | ROI ikut bergetar, muncul napas palsu |
| ROI di garis bahu (A) | Kotak menempel di batas bahu dan background | Tepi horizontal paling jelas terlihat naik-turun | Di baju polos titik fitur sedikit, gerak sulit diukur |
| CLAHE (A) | Meratakan kontras lokal | Fitur tetap terlihat saat cahaya redup atau berubah | Tracking putus saat cahaya redup |
| Blur 5×5 (A) | Gaussian blur di ROI | Meredam noise kamera yang membuat titik bergetar | Sinyal kasar, puncak palsu |
| Optical flow, komponen vertikal (A) | Mengukur pergeseran piksel, hanya arah atas-bawah | Gerak napas vertikal; gerak samping biasanya goyang badan | Tidak ada sinyal / goyang samping ikut terhitung |
| Trimmed mean (A) | Rata-rata tanpa 10% nilai ekstrem | Background yang diam hanya mengecilkan amplitudo; median bisa jadi 0 | Median: sinyal bisa hilang. Mean biasa: outlier masuk |
| Integrasi (A) | Menjumlahkan gerak per frame | Optical flow mengukur kecepatan; yang dibutuhkan posisi | Grafik bergeser fase (laju tetap sama, tapi sulit dibaca) |
| Landmark 11 & 12 (B) | Posisi bahu dari model pose | Tahan terhadap cahaya dan pakaian | Tidak ada sinyal |
| Gabung kiri + kanan | Rata-rata dua bahu | Noise acak tiap sisi saling meredam; cadangan jika satu sisi tertutup | Sinyal lebih noisy |
| Balik tanda | Dikali −1 | Sumbu y gambar mengarah ke bawah; supaya tarik napas = grafik naik | Grafik terbalik (laju tetap sama) |
| Resample 10 Hz | Interpolasi ke jarak waktu yang rata | Filter dan FFT butuh sampling rata; 10 Hz > 2 × 0.7 Hz (Nyquist) | Frekuensi yang dihitung salah |
| Motion gate | Lonjakan kecepatan > 3 × SD (robust) ditandai lalu ditambal | Gerak badan bukan napas; lebih baik menahan angka daripada salah | Angka ngawur saat bergerak |
| Detrend | Buang tren garis lurus | Mengurangi efek tepi filter dan drift (terutama Metode A) | Puncak palsu di ujung jendela |
| Band-pass 0.1–0.7 Hz | Butterworth orde 2, maju-mundur (zero-phase) | Rentang napas manusia 6–42 kali/menit | Drift dan getaran terhitung sebagai napas |
| z-score | (sinyal − rata-rata) / SD | Ambang deteksi puncak berlaku untuk semua orang dan jarak | Ambang tidak cocok untuk orang/jarak lain |
| Interval antar puncak | 60 / median jarak puncak | Resolusi halus | Hanya FFT: resolusi kasar (3 napas/menit) |
| FFT | Frekuensi dengan daya terbesar | Pemeriksa silang; tetap jalan saat napas lambat | Estimasi meragukan tidak terdeteksi |
| Aturan gabungan + status | Puncak & FFT harus sepakat (≤ 3), kualitas FFT ≥ 0.6 | Mencegah angka ngawur saat sinyal buruk | Angka acak tetap tampil |
| Median 5 estimasi | Menghaluskan angka tampil | Angka tidak loncat-loncat | Angka berkedip naik-turun |

### Aturan gabungan

| Kondisi | Keputusan |
|---|---|
| Data < 15 detik | Belum ada angka ("Mengumpulkan data") |
| Bahu hilang > 30% jendela | Angka ditahan ("Bahu sering hilang") |
| Gerakan > 20% jendela | Angka ditahan ("Gerakan terdeteksi") |
| Kualitas FFT < 0.6 | Angka ditahan ("Sinyal tidak stabil") |
| Puncak < 3 (napas lambat) | Pakai hasil FFT |
| Selisih puncak vs FFT ≤ 3 | Pakai hasil interval puncak |
| Selisih > 3 | Angka ditahan ("Sinyal tidak stabil") |

---

## Metode A dan Metode B

| | Metode A (klasik) | Metode B (pose) |
|---|---|---|
| Prinsip | Deteksi sekali (Haar), lalu **lacak** pergeseran piksel | **Deteksi ulang** posisi bahu di setiap frame |
| Yang diukur | Pergeseran antar frame (kecepatan) → dijumlahkan jadi posisi | Posisi bahu langsung |
| Dasar | Pola tekstur piksel | Model yang mengenali bentuk tubuh |
| Preprocessing citra | Perlu (grayscale, CLAHE, blur) | Tidak perlu |
| Noise dominan | Drift (error kecil ikut terjumlah) | Jitter (tebakan bergetar di sekitar posisi asli) |
| Gagal saat | Cahaya berubah, baju polos/kontras rendah, gerak besar | Bahu tertutup |

---

## Pilihan Parameter

Semua parameter ada di [`backend/config.py`](backend/config.py).

| Parameter | Nilai | Alasan |
|---|---|---|
| Resample | 10 Hz | Jauh di atas Nyquist (2 × 0.7 Hz); cukup ringan |
| Band-pass | 0.1–0.7 Hz, Butterworth orde 2 | Rentang napas 6–42 kali/menit |
| Jendela analisis | 20 detik, update tiap 1 detik | Minimal 2 siklus napas lambat (6/menit); lebih panjang makin lambat bereaksi |
| Jarak minimal antar puncak | 1.5 detik | Batas atas 40 napas/menit |
| Prominence puncak | 1.0 (z-score) | Napas bersih ±2.8; riak noise jauh di bawahnya (uji sintetis: 0.5 membuat napas 6/menit terbaca 12.8) |
| Kualitas FFT minimum | 0.6 | Uji sintetis: napas ≥ 0.82, noise median 0.42 |
| Motion gate | 3 × SD robust, sinyal dihaluskan 0.5 detik | Tanpa penghalusan, noise tracking terbaca sebagai gerakan |
| Median tampilan | 5 estimasi | Angka stabil tanpa terlalu lambat |
| ROI bahu (A) | Turun 1.0 × tinggi wajah, ke samping 1.0 × lebar wajah | TODO: nilai akhir hasil tuning visual |
| CLAHE (A) | clipLimit 2.0, tile 8×8 | Meratakan kontras agar titik fitur tetap terdeteksi saat cahaya berubah |
| Tracker (A) | Lucas-Kanade | Ringan (±3 ms/frame); Farneback ±26 ms/frame untuk hasil serupa |
| Agregasi (A) | Trimmed mean 10% | Background yang diam tidak membuat sinyal hilang (median bisa jadi 0) |
| Model pose (B) | `pose_landmarker_full` | Jitter landmark lebih kecil dari `lite` (0.99 vs 1.38 px) dan masih real-time (±32 ms/frame) |
| Visibility minimum (B) | 0.5 | Di bawah ini landmark dianggap tidak terlihat |

---

## Hasil Uji Mandiri

**Cara uji:** bernapas mengikuti pemandu napas di layar selama ±1 menit sambil menekan Spasi setiap tarik napas (hitungan manual), lalu mencatat angka aplikasi. Jarak kamera ±80 cm, duduk tegak.

TODO: isi tabel.

| Tempo | Manual | Metode A | Error A | Metode B | Error B |
|---|---|---|---|---|---|
| 6 | | | | | |
| 12 | | | | | |
| 20 | | | | | |
| 30 | | | | | |
| Gerak kecil (12) | | | | | |
| **MAE** | | | | | |

---

## Perbandingan Metode dan Preprocessing

### Sebelum vs sesudah preprocessing

Aplikasi menghitung laju napas dari data yang **sama** dua kali: tanpa preprocessing dan dengan preprocessing (detrend + band-pass + motion gate). Dengan begitu perbedaannya murni karena preprocessing.

TODO: screenshot (tombol `P`) yang memperlihatkan grafik sinyal mentah vs terfilter.

![Sebelum vs sesudah preprocessing](img/TODO_screenshot_sebelum_sesudah.png)

TODO: isi tabel.

| Tempo | Manual | A tanpa prepro | A dengan prepro | B tanpa prepro | B dengan prepro |
|---|---|---|---|---|---|
| 6 | | | | | |
| 12 | | | | | |
| 20 | | | | | |
| 30 | | | | | |
| **MAE** | | | | | |

---

## Kesimpulan

TODO: metode dan preprocessing terbaik, beserta alasannya berdasarkan hasil di atas.

---

## Keterbatasan

- Baju yang warnanya mirip background menyulitkan Metode A (titik fitur sedikit).
- Bersandar ke kursi meredam gerak bahu.
- Cahaya sangat redup dan gerakan besar membuat angka ditahan.
- Kalibrasi Haar gagal kalau wajah miring atau tertutup.
- Respons terhadap perubahan laju napas tertunda ±10–15 detik (jendela 20 detik + median 5).
- Bicara mengganggu gerak bahu.
- TODO: keterbatasan versi web (FPS, perangkat lemah).

---

## Privasi

- **Tidak ada server.** Semua frame kamera diproses langsung di browser pengguna (OpenCV.js dan MediaPipe berjalan lokal). Tidak ada frame atau video yang dikirim ke mana pun.
- **Tidak ada video yang disimpan.** Frame hanya ada di memori selama diproses, lalu dibuang.
- Model dan library (OpenCV.js, model pose, Haar cascade) disajikan dari repositori ini sendiri, tanpa CDN pihak ketiga.
- Satu-satunya yang bisa disimpan adalah **angka** lewat tombol *Download CSV* (waktu, posisi bahu, sinyal, laju napas), dan itu hanya terjadi kalau pengguna menekannya sendiri. File itu tersimpan di komputer pengguna, bukan dikirim ke server.

---

## Penggunaan AI

<!-- TODO: isi dengan versi sendiri -->

---

## Referensi

- Liu, C. et al. (2017). *Noncontact spirometry with a webcam.* J Biomed Opt. [doi:10.1117/1.JBO.22.5.057002](https://doi.org/10.1117/1.JBO.22.5.057002)
- Massaroni, C. et al. (2019). *Non-Contact Monitoring of Breathing Pattern and Respiratory Rate via RGB Signal Measurement.* Sensors. [doi:10.3390/s19122758](https://doi.org/10.3390/s19122758)
- Romano, C. et al. (2021). *Non-Contact Respiratory Monitoring Using an RGB Camera for Real-World Applications.* Sensors. [doi:10.3390/s21155126](https://doi.org/10.3390/s21155126)
- Wang, W. & den Brinker, A. C. (2022). *Algorithmic insights of camera-based respiratory motion extraction.* Physiol. Meas. [doi:10.1088/1361-6579/ac5b49](https://doi.org/10.1088/1361-6579/ac5b49)
- Maxwell, R. et al. (2023). *Non-Contact Breathing Rate Detection Using Optical Flow.* IMVIP. [arXiv:2311.08426](https://arxiv.org/abs/2311.08426)
- Nguyen, N. et al. (2025). *Quality-Aware Framework for Video-Derived Respiratory Signals.* [arXiv:2512.14093](https://arxiv.org/abs/2512.14093)
