# WHAT IF? — 3D Scene Engine

## Tujuan
Mesin 3D dipisahkan dari objek. Kamera isometrik, pencahayaan, renderer, dan sistem animasi digunakan ulang. Setiap objek disimpan sebagai aset GLB terpisah dan dipanggil berdasarkan ID.

## File
- `scene-engine.js`: renderer Three.js, kamera, lampu, pemuat GLB, AnimationMixer, transform, dan lifecycle.
- `scene-library.json`: katalog objek, kemampuan gerak, dan persyaratan detail.
- `animation-test.html`: demo ayam prosedural yang sudah disetujui secara visual; belum diganti dan tetap menjadi pembanding.

## Format data adegan yang akan dikirim storyboard
```json
{
  "scene_id": 1,
  "duration": 6,
  "objects": [
    {
      "id": "chicken_01",
      "model": "chicken",
      "asset": "assets/3d/chicken.glb",
      "position": [0, 0, 0],
      "rotation": [0, 0, 0],
      "scale": 1,
      "action": "peck"
    }
  ],
  "camera": { "target": [0, 1, 0] }
}
```

## Kontrak aset
Model GLB sebaiknya memiliki:
- mesh terpisah untuk bagian yang perlu bergerak;
- pivot/armature dan skinning untuk karakter;
- klip animasi bernama jelas (mis. `Idle`, `Walk`, `Peck`);
- tekstur/material yang sudah disiapkan;
- skala dan orientasi konsisten.

## Status saat ini
Fondasi pemuatan model dan animasi sudah dibuat, tetapi belum dihubungkan ke produksi MP4. Katalog selain ayam masih berupa rencana; jangan menganggap file modelnya sudah tersedia. Tahap berikutnya adalah memindahkan model ayam yang sudah disetujui ke modul objek, lalu menguji pergantian model dan animasi di halaman demo terpisah. Setelah stabil, baru sambungkan storyboard dan renderer video.

## Tahap perpustakaan aset (uji terisolasi)
- `scene-object-library.js`: modul builder objek prosedural dan resolver ID/alias.
- `asset-library-test.html`: halaman uji terpisah untuk memuat aset dari katalog.
- Ayam terdaftar sebagai `available` dan `reusable`; builder mengembalikan model beserta fungsi pembaruan animasi.
- Objek lain tetap `planned`; resolver menolak objek yang belum tersedia dan tidak menggantinya secara keliru.
- Uji: buka `https://enamsisi.github.io/whatif-video-maker/asset-library-test.html`, pilih objek, lalu tekan **Muat objek dari library**. Ayam harus muncul; manusia/mobil/pohon/planet harus menampilkan status belum tersedia.
- Ini baru resolver dan satu builder prosedural. Pembuatan model 3D baru secara otomatis dari deskripsi storyboard belum diimplementasikan dan belum terhubung ke workflow produksi.


## Pembaruan library objek prosedural
- `scene-object-library.js`: builder reusable tersedia untuk chicken, tree, car, dan planet. Objek dibangun sebagai geometri Three.js, bukan file GLB eksternal.
- `storyboard-scene-adapter.js`: membaca field `OBJEK_3D`, mencocokkan ID/alias ke katalog, mengirim aksi ke builder, dan mengumpulkan objek yang belum tersedia ke antrean unik.
- `storyboard-3d-test.html`: halaman uji menampilkan beberapa objek yang tersedia dan daftar kebutuhan objek yang belum tersedia.
- Manusia tetap `planned`; belum dibuat karena perlu model anatomi dan rig gerak yang layak. Objek lain yang tidak dikenal hanya masuk antrean, tidak diganti dengan model yang keliru.
- Belum ada AI text-to-3D atau penyimpanan GLB otomatis ke Cloudflare R2. Model yang ada sekarang dibuat secara prosedural dan dibangun ulang dari kode saat halaman dijalankan.

## Storyboard animation prototype (2026-12-05)
- `storyboard-animation.html` is a separate browser-based 3D animation test studio. It reads the storyboard blocks, switches through scenes according to each duration, loads reusable objects from the catalog, applies their supported procedural action, and applies camera motion separately.
- The page can record the Three.js canvas with browser `MediaRecorder` and export a local WebM file without a paid render service.
- The storyboard generator prompt has been revised in the Activepieces draft to request genuine stylized 3D scenes and a one-line `OBJEK_3D` JSON array per scene.
- The Activepieces storyboard flow validates successfully, but its prompt change is still a draft and has not been published.
- Current limitation: only chicken, tree, car, and planet have procedural builders. Unknown models are reported, not generated automatically. Current object actions are simple predefined procedural cycles; detailed natural-language motion parameters, audio mixing, MP4 export, and production-site integration remain future work.
- Test URL: `https://enamsisi.github.io/whatif-video-maker/storyboard-animation.html`.


## Perluasan library prosedural (2026-12-05)
- Menambahkan builder reusable untuk manusia, rumah, meja, kursi, buku, ponsel, komputer, uang/koin, cangkir, botol, mangkuk, piring, apel/makanan, roti, pisang, matahari, awan, gunung, batu, dan api.
- Semua objek dibangun dari geometri Three.js dan terdaftar di `scene-library.json`; kode tersimpan di repository sehingga model dapat dibuat ulang dan digunakan kembali.
- Ini adalah model stylized sederhana, bukan aset anatomi/tekstur realistis atau rig karakter profesional. Aksi umum seperti bergerak, berputar, dan bergoyang tersedia secara sederhana; ayam tetap memiliki aksi khusus.
- Nama alias Indonesia dan Inggris ditambahkan agar storyboard lebih mudah menemukan objek.


## Storyboard Motion Director (2026-12-06)
- `storyboard-motion-director.js` translates Indonesian/English action descriptions into supported object actions (walk, run, peck, scratch, jump, drive, sway, rotate, and related actions).
- Camera cues are read from `KAMERA`, `CAMERA_MOTION`, `GERAKAN_KAMERA`, or the existing `GERAKAN` field. Supported cues include close-up/medium/wide framing, zoom in/out, pan/slide, tilt, orbit, and follow/tracking of the first active object.
- `storyboard-scene-adapter.js` applies inferred actions when an object does not specify a non-idle action. Explicit object actions take precedence.
- `storyboard-animation.html` uses the director during preview and WebM recording. This remains a deterministic rule-based director, not an AI model that can understand every arbitrary sentence.
- The feature uses the existing procedural object library. It does not yet convert arbitrary images into rigged 3D models, create new anatomical rigs, or connect to the production MP4/voice-over workflow.
- Test in the isolated studio: `https://enamsisi.github.io/whatif-video-maker/storyboard-animation.html` after these changes are merged to `main`.
