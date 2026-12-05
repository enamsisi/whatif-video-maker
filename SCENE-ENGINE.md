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