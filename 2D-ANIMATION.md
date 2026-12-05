# WHAT IF? — 2D Layer Animation

## Tujuan
Menghasilkan animasi ilustrasi 2D dari gambar storyboard, tanpa Three.js dan tanpa mengubah gaya visual WHAT IF menjadi 3D.

## Alur aset per scene
1. Storyboard parser menghasilkan `background_prompt` dan `subject_prompt`.
2. `background_prompt` membuat ilustrasi lingkungan tanpa subjek utama.
3. `subject_prompt` membuat satu karakter/objek utama utuh di atas latar hijau murni (#00FF00).
4. Kedua PNG disimpan ke Cloudflare R2:
   - `whatif-scenes/scene-N.png` = latar
   - `whatif-scenes/subject-N.png` = sprite subjek
5. Collector mengembalikan `background_url`, `subject_url`, `action_motion`, narasi, dan durasi.

## Browser studio
File: `storyboard-2d-animation.html`

Studio membaca `whatif_last_images` dari localStorage, menghapus latar hijau pada sprite, menumpuk sprite di atas latar, lalu memberi gerakan berdasarkan aksi storyboard. Preview dan perekaman WebM berjalan di browser. Jika `whatif_last_voice_url` tersedia, voice-over ditambahkan ke rekaman.

## Gerakan versi awal
- walk/run: perpindahan horizontal dan bobbing;
- peck: gerakan menunduk/condong;
- scratch: gerakan badan dan hentakan kecil;
- jump: lompatan;
- rotate/sway: rotasi atau ayunan ringan.

## Batasan yang harus dijelaskan
- Sprite saat ini adalah satu gambar utuh; sistem belum memisahkan kepala, badan, sayap, tangan, atau kaki menjadi rig sendi. Gerakan anggota tubuh independen belum tersedia.
- Latar hijau dihapus dengan chroma-key di browser. Warna hijau yang kebetulan muncul pada subjek bisa ikut terhapus; prompt meminta subjek tidak memakai hijau dan menghindari pantulan hijau.
- AI menghasilkan latar dan sprite melalui dua permintaan gambar per scene. Ini menambah penggunaan kuota/biaya dibanding satu gambar per scene. Jangan jalankan tes generasi tanpa persetujuan pengguna.
- Gambar lama yang hanya memiliki `public_url` tidak cukup. Studio membutuhkan `background_url` dan `subject_url` yang dibuat oleh workflow terbaru.
- Posisi sprite awal dipusatkan secara otomatis; pencocokan posisi/ukuran yang lebih presisi dan rig anggota tubuh adalah pekerjaan berikutnya.

## Uji
Setelah workflow gambar terbaru dipublikasikan dan gambar baru dibuat, buka:
`https://enamsisi.github.io/whatif-video-maker/storyboard-2d-animation.html`

Tidak ada generation job yang dijalankan saat implementasi ini; tidak ada kredit gambar yang digunakan.
