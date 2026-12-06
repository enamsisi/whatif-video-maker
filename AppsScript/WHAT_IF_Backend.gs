const MODEL = "gemini-3.5-flash-lite";
const STORYBOARD_CACHE_PREFIX = "whatif_storyboard_job_";

function jsonp_(callback, result) {
  return ContentService
    .createTextOutput(callback + "(" + JSON.stringify(result) + ");")
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = params.action || "";
  const callback = params.callback || "";

  if (!action) {
    return ContentService.createTextOutput("WHAT IF Backend aktif")
      .setMimeType(ContentService.MimeType.TEXT);
  }

  if (!/^[$_a-zA-Z][$_a-zA-Z0-9]*$/.test(callback)) {
    return ContentService.createTextOutput("Callback tidak valid.")
      .setMimeType(ContentService.MimeType.TEXT);
  }

  if (action === "storyboardStatus") {
    const jobId = String(params.jobId || "");
    if (!/^sb_[0-9]+_[0-9]+$/.test(jobId)) {
      return jsonp_(callback, { ok: false, error: "ID pekerjaan storyboard tidak valid." });
    }

    const cached = CacheService.getScriptCache()
      .get(STORYBOARD_CACHE_PREFIX + jobId);

    if (!cached) {
      return jsonp_(callback, {
        ok: false,
        error: "Status pekerjaan tidak ditemukan atau masa penyimpanannya habis."
      });
    }

    return jsonp_(callback, JSON.parse(cached));
  }

  let result;

  try {
    if (action === "narrative") {
      const idea = String(params.idea || "").trim();
      const duration = Number(params.duration || 60);
      const format = String(params.format || "9:16");
      const resolution = String(params.resolution || "1080x1920");
      const voice = String(params.voice || "energetic");

      if (!idea) throw new Error("Ide video masih kosong.");
      if (!Number.isFinite(duration) || duration < 15 || duration > 600) {
        throw new Error("Durasi harus 15 sampai 600 detik.");
      }

      result = {
        ok: true,
        text: generateNarrative(idea, duration, format, resolution, voice)
      };
    } else if (action === "storyboard") {
      // Jalur GET lama tetap dipertahankan untuk kompatibilitas.
      const script = String(params.script || "").trim();
      const duration = Number(params.duration || 60);
      const format = String(params.format || "9:16");
      const resolution = String(params.resolution || "1080x1920");

      if (!script) throw new Error("Narasi masih kosong.");
      if (!Number.isFinite(duration) || duration < 15 || duration > 600) {
        throw new Error("Durasi harus 15 sampai 600 detik.");
      }

      result = {
        ok: true,
        storyboard: generateStoryboard(script, duration, format, resolution)
      };
    } else {
      throw new Error("Aksi tidak dikenal: " + action);
    }
  } catch (error) {
    result = { ok: false, error: error.message || "Terjadi kesalahan." };
  }

  return jsonp_(callback, result);
}

function doPost(e) {
  try {
    // Menerima payload dari form POST baru maupun JSON lama.
    let body = {};
    if (e && e.parameter && e.parameter.payload) {
      body = JSON.parse(e.parameter.payload);
    } else if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents || "{}");
    }

    if (body.type === "storyboard") {
      const jobId = String(body.jobId || "");
      const script = String(body.script || "").trim();
      const duration = Number(body.duration || 60);
      const format = String(body.format || "9:16");
      const resolution = String(body.resolution || "1080x1920");

      if (!/^sb_[0-9]+_[0-9]+$/.test(jobId)) {
        throw new Error("ID pekerjaan storyboard tidak valid.");
      }
      if (!script) throw new Error("Narasi masih kosong.");
      if (!Number.isFinite(duration) || duration < 15 || duration > 600) {
        throw new Error("Durasi harus 15 sampai 600 detik.");
      }

      const cache = CacheService.getScriptCache();
      const cacheKey = STORYBOARD_CACHE_PREFIX + jobId;
      cache.put(cacheKey, JSON.stringify({ ok: true, status: "processing" }), 21600);

      try {
        const storyboard = generateStoryboard(script, duration, format, resolution);
        const completed = {
          ok: true,
          status: "completed",
          storyboard: storyboard
        };
        const serialized = JSON.stringify(completed);

        if (serialized.length > 95000) {
          throw new Error("Hasil storyboard terlalu besar untuk penyimpanan sementara.");
        }

        cache.put(cacheKey, serialized, 21600);
      } catch (storyboardError) {
        cache.put(cacheKey, JSON.stringify({
          ok: true,
          status: "failed",
          error: storyboardError.message || "Pembuatan storyboard gagal."
        }), 21600);
      }

      return ContentService.createTextOutput("STORYBOARD_JOB_RECEIVED")
        .setMimeType(ContentService.MimeType.TEXT);
    }

    // Jalur Generate Ide lama tetap dipertahankan.
    const apiKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
    if (!apiKey) throw new Error("GEMINI_API_KEY belum tersimpan.");

    const preference = body.preference || "";
    const prompt = `
Buat tepat 5 ide video edukasi singkat berkonsep WHAT IF?
berdasarkan preferensi berikut: ${preference}.

Jika preference kosong, pilih tema sains, alam, tubuh manusia,
teknologi, atau kehidupan sehari-hari yang menarik.

Ide harus berupa pertanyaan hipotetis yang kuat, mudah
divisualisasikan, punya konsekuensi sebab-akibat yang masuk akal,
dan aman untuk audiens umum.

Hindari ide yang hanya mengandalkan kehancuran, horor,
atau sensasi tanpa dasar ilmiah.

Variasikan tema. Tulis dalam Bahasa Indonesia.
Keluarkan HANYA daftar bernomor 1 sampai 5,
satu ide per baris, tanpa pembuka atau penjelasan.
`;

    const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
      MODEL + ":generateContent";

    const response = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: { "x-goog-api-key": apiKey },
      payload: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 700 }
      }),
      muteHttpExceptions: true
    });

    const result = JSON.parse(response.getContentText());
    if (response.getResponseCode() !== 200) {
      throw new Error(result.error ? result.error.message : "Permintaan Gemini gagal.");
    }

    const output = result.candidates[0].content.parts
      .map(part => part.text || "").join("").trim();

    return ContentService.createTextOutput(output)
      .setMimeType(ContentService.MimeType.TEXT);

  } catch (error) {
    return ContentService.createTextOutput("ERROR: " + error.message)
      .setMimeType(ContentService.MimeType.TEXT);
  }
}

function generateNarrative(idea, duration, format, resolution, voice) {
  const apiKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY belum tersimpan.");

  const prompt = `
Buat naskah video edukasi WHAT IF? berbahasa Indonesia berdasarkan data berikut.

IDE: ${idea}
DURASI VIDEO (detik): ${duration}
FORMAT: ${format}
RESOLUSI: ${resolution}
GAYA SUARA: ${voice}

ARAH GAYA NARASI

Buat narasi yang menghibur, ringan, kreatif, dan energik.
Bangun rasa penasaran sejak kalimat pertama.
Gunakan humor cerdas, situasi unik, kejutan lucu, dan perbandingan kehidupan sehari-hari jika sesuai.
Kembangkan cerita secara bertahap melalui hubungan sebab dan akibat.
Hindari suasana horor, menegangkan, apokaliptik, tragedi, atau bencana yang menakutkan.
Jangan menjadikan kematian, cedera, penderitaan, atau kehancuran sebagai bahan lelucon.
Fokus pada konsekuensi yang lucu, aneh, merepotkan, mengejutkan, atau tidak biasa tetapi tetap masuk akal secara ilmiah.
Gunakan Bahasa Indonesia yang alami dan mudah dipahami.
Narasi harus edukatif dan menyenangkan, bukan fiksi tanpa dasar atau sensasi kosong.

ATURAN HUMOR

Jangan memaksakan setiap topik WHAT IF menjadi komedi.
Humor mengikuti karakter topik.
Jika situasinya memang berpotensi lucu, kembangkan secara alami.
Jika tidak, fokus pada keanehan, keunikan, dan konsekuensi menarik yang tidak terduga.
Jangan mengarang reaksi lucu dari hewan atau benda hanya demi lelucon.
Gunakan humor situasional dan perbandingan sehari-hari secukupnya.
Hindari lelucon yang dipaksakan atau berulang.

AKURASI ILMIAH — PRIORITAS UTAMA

Utamakan hukum fisika, data, dan pengetahuan ilmiah yang dapat dipertanggungjawabkan.
Bedakan fakta, perhitungan, perkiraan, dan ketidakpastian.
Setiap konsekuensi harus memiliki hubungan sebab-akibat yang masuk akal dan dapat dijelaskan.
Jangan membuat klaim tanpa dasar tentang gempa global, letusan gunung, kerusakan tektonik, kepunahan, atau bencana besar.
Jangan menyimpulkan suatu peristiwa otomatis terjadi hanya karena adanya gaya, energi, tekanan, atau momentum. Jelaskan mekanismenya.
Hindari angka, kecepatan, skala, dan perbandingan waktu yang tidak memiliki dasar.
Pastikan konsekuensi sesuai dengan skenario dan asumsi yang digunakan.
Jelaskan asumsi penting secara singkat jika hasil bergantung pada kondisi tertentu.
Jika bukti tidak cukup, nyatakan bahwa dampaknya belum dapat dipastikan daripada mengarang.
Hindari klaim mutlak jika hasilnya bergantung pada kondisi.
Humor boleh berasal dari konsekuensi yang masuk akal, bukan dari memalsukan sains.

STRUKTUR CERITA

Mulai dengan pertanyaan, hook, atau situasi unik.
Bangun skenario secara bertahap: apa yang terjadi pertama kali, mengapa, lalu dampak lucu, aneh, atau tidak biasa.
Jelaskan hubungan sebab-akibat dengan sederhana dan akurat.
Gunakan humor secara alami jika sesuai.
Jaga alur dan tempo agar tetap menarik.

ENDING

Akhiri dengan SATU pertanyaan kuat yang relevan dan mengundang pemikiran atau diskusi.
Pertanyaan boleh lucu jika topiknya sesuai, atau menggugah rasa penasaran jika tidak.
Kalimat terakhir harus berupa pertanyaan.
Jangan menambahkan kesimpulan, rangkuman, atau kalimat penutup.
Hindari frasa seperti "Jadi...", "Kesimpulannya...", atau "Itulah yang akan terjadi...".
Jangan menjawab pertanyaan terakhir dalam naskah.

DURASI

Sesuaikan panjang naskah dengan durasi video yang diminta.
Gunakan kecepatan narasi Bahasa Indonesia sekitar 130–145 kata per menit.
Hindari kalimat pengisi dan pengulangan.

OUTPUT

Keluarkan hanya teks narasi yang siap diperiksa dan diedit.
Jangan membuat storyboard, arahan visual, arahan kamera, judul tambahan, daftar poin, atau penjelasan proses.
Gunakan sudut pandang orang ketiga.
Narator hanya berupa suara voice-over dan tidak tampil sebagai karakter.
`;

  const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
    MODEL + ":generateContent";

  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.9, maxOutputTokens: 5000 }
    }),
    muteHttpExceptions: true
  });

  const data = JSON.parse(response.getContentText());
  if (response.getResponseCode() !== 200) {
    throw new Error(data.error && data.error.message ? data.error.message : "Permintaan Gemini gagal.");
  }

  const output = data.candidates && data.candidates[0] &&
    data.candidates[0].content && data.candidates[0].content.parts
    ? data.candidates[0].content.parts.map(part => part.text || "").join("").trim()
    : "";

  if (!output) throw new Error("Gemini tidak menghasilkan narasi.");
  return output;
}

function generateStoryboard(script, duration, format, resolution) {
  const apiKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY belum tersimpan.");

  const prompt = `
Buat STORYBOARD VISUAL untuk video edukasi WHAT IF? berbahasa Indonesia. Tugas utama: membaca seluruh narasi, memahami alur gagasan, lalu menentukan GAMBAR-GAMBAR yang benar-benar diperlukan untuk menjelaskan cerita. Jangan membagi narasi berdasarkan jumlah kalimat atau durasi tetap.

NARASI LENGKAP:
${script}

DURASI TARGET VIDEO: ${duration} detik
FORMAT: ${format}
RESOLUSI: ${resolution}

KONSEP VISUAL WHAT IF:
- Ilustrasi digital 2D modern bergaya editorial, bukan 3D, bukan fotorealistik, bukan anime, dan bukan gaya chibi.
- Outline bersih, tegas, jelas, konsisten ketebalannya.
- Bentuk sederhana, mudah dikenali, proporsional, ekspresif. Anatomi karakter dan skala objek harus wajar.
- Gunakan outline rapi seperlunya, pewarnaan bersih, gradasi dan bayangan 2D yang halus.
- Pilih palet warna yang menarik, harmonis, kaya namun terkontrol; gunakan kontras warna untuk menonjolkan subjek utama.
- Palet warna konsisten antar gambar; hindari perubahan gaya.
- Latar ilustrasi 2D relevan dan cukup detail, bukan putih kosong.
- Jaga konsistensi desain karakter berulang: wajah, rambut, pakaian, warna, aksesori, proporsi.
- Komposisi mudah dibaca dengan subjek utama jelas.
- Ikuti format yang diminta; untuk 9:16 gunakan portrait.
- Sudut pandang orang ketiga. Narator hanya berupa voice-over; jangan tampilkan narator, presenter, host, atau karakter yang berbicara ke kamera.
- Jangan meniru merek, logo, atau karakter berhak cipta.

ATURAN MENENTUKAN JUMLAH GAMBAR — SANGAT PENTING:
- Baca dan pahami seluruh narasi dari awal sampai akhir sebelum menentukan storyboard.
- Satu gambar mewakili satu UNIT GAGASAN VISUAL, bukan otomatis satu kalimat dan bukan satu durasi tetap.
- Jika beberapa kalimat pendek masih menjelaskan gagasan, situasi, tempat, dan momen yang sama, GABUNGKAN menjadi satu gambar.
- Jika satu kalimat panjang memuat beberapa kejadian, perubahan situasi, lokasi, atau gagasan yang secara visual perlu ditampilkan terpisah, PECAH menjadi beberapa gambar.
- Buat gambar baru hanya ketika ada kebutuhan visual yang jelas: perubahan gagasan, aksi/peristiwa penting, tempat, waktu, skala, atau akibat yang perlu diperlihatkan.
- Jangan membuat gambar baru hanya karena narasi berganti kalimat.
- Jangan menggabungkan bagian narasi yang membutuhkan visual berbeda hanya demi mengurangi jumlah gambar.
- Tidak ada target jumlah gambar tetap. Jangan memaksakan 8–10 gambar atau jumlah tertentu. Video 60 detik bisa membutuhkan sedikit atau banyak gambar tergantung isi narasi.
- Pastikan seluruh narasi tercakup berurutan, tanpa bagian hilang, diulang, diringkas, atau dipindahkan.
- Field NARASI setiap gambar harus berisi kutipan persis dan berurutan dari naskah sumber. Gabungan beberapa kalimat diperbolehkan jika masih satu unit gagasan visual.
- Durasi setiap gambar mengikuti banyaknya narasi yang ditempelkan pada gambar itu dan kecepatan baca wajar. Gunakan estimasi yang totalnya mendekati durasi target. Jangan membagi rata secara otomatis. Durasi final nantinya akan diselaraskan dengan voice-over.

ARAH PRODUKSI GAMBAR DAN GERAKAN:
- Setiap unit storyboard menghasilkan SATU ilustrasi 2D utuh, bukan kumpulan sprite, bukan background terpisah, dan bukan layer objek.
- Ilustrasi harus sudah memiliki komposisi, karakter, objek, dan latar yang lengkap serta menarik ketika diam.
- Jangan mengandalkan gerakan karakter atau objek yang tidak akan dibuat. Gambar harus tetap menyampaikan inti gagasan tanpa animasi objek.
- Animasi tahap berikutnya hanya menggunakan gerakan kamera pada gambar utuh: zoom in/out, pan/slide kiri-kanan-atas-bawah, atau kamera diam.
- Pilih gerakan kamera yang membantu fokus visual dan alur narasi. Jangan memberi gerakan kamera hanya sebagai hiasan.
- Jangan meminta AI memisahkan objek, membuat rig, atau menghasilkan video.
- Hindari komposisi terlalu lebar atau terlalu jauh; sisakan ruang yang cukup agar pan/zoom tidak memotong subjek penting.
- Tentukan titik fokus kamera dan arah gerakan dengan jelas.

FORMAT WAJIB SETIAP GAMBAR:
ADEGAN 1 | DURASI: ... detik
NARASI: kutipan persis dari naskah yang diwakili gambar ini
GAGASAN_VISUAL: inti gagasan yang harus dipahami penonton
VISUAL: deskripsi lengkap ilustrasi 2D utuh, subjek, ekspresi/pose, objek, latar, dan hubungan antar elemen
KOMPOSISI: jenis shot, sudut pandang, posisi subjek, ruang kosong, dan titik fokus
KAMERA: instruksi gerakan kamera yang akan diterapkan pada gambar utuh
GERAKAN: tepat satu kode: zoomIn, zoomOut, slideLeft, slideRight, slideUp, slideDown, none
LINGKUNGAN: lokasi, latar, waktu, suasana, dan elemen pendukung.

PANDUAN DURASI:
- Perkirakan durasi berdasarkan panjang kutipan narasi pada gambar dengan kecepatan voice-over dokumenter yang wajar.
- Tambahkan waktu visual singkat jika gambar perlu ditahan agar informasi terbaca.
- Jangan membuat semua gambar berdurasi sama.
- Jumlah durasi seluruh gambar harus mendekati durasi target, tetapi jangan mengorbankan cakupan narasi atau logika visual.

KELUARAN:
- Keluarkan storyboard saja tanpa pembuka atau penutup.
- Gunakan format field di atas secara konsisten untuk setiap gambar.
- Nomor ADEGAN berurutan mulai dari 1. Setiap ADEGAN adalah satu unit gambar, bukan pembagian kalimat atau durasi tetap.
- Pastikan kutipan NARASI seluruh gambar jika disambungkan kembali sama persis dengan narasi sumber, dari awal sampai akhir.
- Jangan menyertakan prompt video AI, aksi gerak karakter, atau objek yang harus dianimasikan.
`;

  const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
    MODEL + ":generateContent";

  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.25, maxOutputTokens: 6000 }
    }),
    muteHttpExceptions: true
  });

  const data = JSON.parse(response.getContentText());
  if (response.getResponseCode() !== 200) {
    throw new Error(data.error && data.error.message ? data.error.message : "Permintaan Gemini gagal.");
  }

  const output = data.candidates && data.candidates[0] &&
    data.candidates[0].content && data.candidates[0].content.parts
    ? data.candidates[0].content.parts.map(part => part.text || "").join("").trim()
    : "";

  if (!output) throw new Error("Gemini tidak menghasilkan storyboard.");
  return output;
}
