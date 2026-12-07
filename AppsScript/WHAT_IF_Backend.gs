const MODEL = "gemini-3.5-flash-lite";
const STORYBOARD_CACHE_PREFIX = "whatif_storyboard_job_";
const VOICEOVER_CACHE_PREFIX = "whatif_voiceover_job_";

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
    return ContentService.createTextOutput("WHAT IF Backend aktif — uji sinkronisasi")
      .setMimeType(ContentService.MimeType.TEXT);
  }

  if (!/^[$_a-zA-Z][$_a-zA-Z0-9]*$/.test(callback)) {
    return ContentService.createTextOutput("Callback tidak valid.")
      .setMimeType(ContentService.MimeType.TEXT);
  }

  if (action === "imageStatus") {
    const jobId = String(params.jobId || "");
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) {
      return jsonp_(callback, { ok: false, status: "failed", error: "ID pekerjaan gambar tidak valid." });
    }
    try {
      return jsonp_(callback, processImageJobStep_(jobId));
    } catch (imageError) {
      return jsonp_(callback, { ok: false, status: "failed", error: imageError.message || "Gagal memproses gambar." });
    }
  }

  if (action === "voiceoverStatus") {
    const jobId = String(params.jobId || "");
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) {
      return jsonp_(callback, { ok: false, status: "failed", error: "ID pekerjaan voice-over tidak valid." });
    }
    const cached = CacheService.getScriptCache().get(VOICEOVER_CACHE_PREFIX + jobId);
    if (!cached) {
      return jsonp_(callback, { ok: false, status: "failed", error: "Status pekerjaan voice-over tidak ditemukan atau masa penyimpanannya habis." });
    }
    return jsonp_(callback, JSON.parse(cached));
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

    if (body.type === "voiceoverStart") {
      const jobId = String(body.jobId || "");
      const narration = String(body.narration || "").trim();
      const voiceStyle = String(body.voiceStyle || "energetic");
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) throw new Error("ID pekerjaan voice-over tidak valid.");
      if (!narration) throw new Error("Narasi masih kosong.");
      if (narration.length > 50000) throw new Error("Narasi terlalu panjang untuk satu proses voice-over (maksimal 50.000 karakter).");

      const cache = CacheService.getScriptCache();
      const cacheKey = VOICEOVER_CACHE_PREFIX + jobId;
      cache.put(cacheKey, JSON.stringify({ ok: true, status: "processing" }), 21600);
      try {
        const audioUrl = generateAndStoreVoiceOver_(narration, jobId, voiceStyle);
        cache.put(cacheKey, JSON.stringify({
          ok: true,
          status: "completed",
          jobId: jobId,
          audio_url: audioUrl
        }), 21600);
      } catch (voiceError) {
        cache.put(cacheKey, JSON.stringify({
          ok: false,
          status: "failed",
          error: voiceError.message || "Pembuatan voice-over gagal."
        }), 21600);
      }
      return ContentService.createTextOutput("VOICEOVER_JOB_RECEIVED")
        .setMimeType(ContentService.MimeType.TEXT);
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

    if (body.type === "imageStart") {
      const jobId = String(body.jobId || "");      const storyboard = String(body.storyboard || "").trim();      const format = String(body.format || "9:16");
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) throw new Error("ID pekerjaan gambar tidak valid.");
      if (!storyboard) throw new Error("Storyboard masih kosong.");
      if (storyboard.length > 70000) throw new Error("Storyboard terlalu besar untuk antrean gambar (maksimal 70.000 karakter).");
      const scenes = parseStoryboardScenes_(storyboard);
      if (!scenes.length) throw new Error("Tidak ditemukan unit gambar berformat ADEGAN pada storyboard.");
      const job = {
        ok: true,
        jobId: jobId,
        status: "processing",
        format: format,
        scenes: scenes,
        nextIndex: 0,
        images: [],
        createdAt: new Date().toISOString()
      };
      const serializedJob = JSON.stringify(job);
      if (serializedJob.length > 95000) throw new Error("Data antrean gambar terlalu besar untuk penyimpanan sementara.");
      CacheService.getScriptCache().put(IMAGE_JOB_PREFIX + jobId, serializedJob, 21600);
      return ContentService.createTextOutput("IMAGE_JOB_RECEIVED")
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
function getStoryboardSafeAreaGuidance_(format) {
  const ratio = String(format || "9:16");
  if (ratio === "16:9") {
    return "Untuk video landscape 16:9, gambar sumber FLUX.1 Schnell akan dipotong otomatis dari tengah atas-bawah agar memenuhi frame. Jika sumber berbentuk persegi, hanya sekitar 56% bagian tengah dari tinggi gambar yang akan terlihat. Tempatkan seluruh subjek utama dan informasi penting di pita horizontal tengah tersebut; 22% bagian atas dan bawah sumber hanya untuk latar atau objek pendukung yang aman terpotong. Sisakan sekitar 15% bagian bawah frame akhir untuk subtitle.";
  }
  if (ratio === "1:1") {
    return "Untuk video square 1:1, pertahankan seluruh informasi penting di area tengah sekitar 80% lebar dan tinggi gambar. Sisakan sekitar 15% bagian bawah frame untuk subtitle.";
  }
  return "Untuk video portrait 9:16, gambar sumber FLUX.1 Schnell akan dipotong otomatis dari tengah kiri-kanan agar memenuhi frame. Jika sumber berbentuk persegi, hanya sekitar 56% bagian tengah dari lebar gambar yang akan terlihat. Tempatkan seluruh subjek utama dan semua informasi penting di pita vertikal tengah tersebut; 22% sisi kiri dan kanan sumber hanya untuk latar atau objek pendukung yang aman terpotong. Jangan letakkan kepala, wajah, tangan penting, benda penjelas, label, angka, atau tulisan penting di sisi yang berisiko hilang. Sisakan sekitar 18% bagian bawah frame akhir untuk subtitle.";
}

function getImageSafeAreaGuidance_(format) {
  const ratio = String(format || "9:16");
  if (ratio === "16:9") {
    return "SAFE AREA FOR AUTOMATIC LANDSCAPE CROP: The final video frame is 16:9. The source image will be center-cropped automatically. If the generated source is square, only the central 56% of its height remains visible; keep every essential subject and detail inside this central horizontal band. The top and bottom outer 22% are crop-only background areas. Keep the lower 15% of the final frame visually quiet for subtitles.";
  }
  if (ratio === "1:1") {
    return "SAFE AREA: The final video frame is square. Keep all essential subjects and details inside the central 80% of the image, and leave the lower 15% visually quiet for subtitles.";
  }
  return "SAFE AREA FOR AUTOMATIC PORTRAIT CROP: The final video frame is 9:16. The source image will be center-cropped automatically. If the generated source is square, only the central 56% of its width remains visible; keep every essential subject and detail inside this central vertical band. The outer 22% on both the left and right are crop-only background areas. Never place faces, heads, important hands, key objects, labels, numbers, or essential text in those side areas. Keep the lower 18% of the final frame visually quiet for subtitles.";
}

function generateStoryboard(script, duration, format, resolution) {
  const safeAreaGuidance = getStoryboardSafeAreaGuidance_(format);
  const apiKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");  if (!apiKey) throw new Error("GEMINI_API_KEY belum tersimpan.");

  const prompt = `
TUGAS:
Ubah narasi lengkap berikut menjadi rangkaian UNIT VISUAL untuk video edukasi WHAT IF. Storyboard adalah instruksi untuk membuat gambar, BUKAN naskah narasi dan BUKAN daftar adegan film. Fokus hanya pada apa yang harus terlihat di setiap gambar, bagaimana susunannya, dan berapa lama gambar ditampilkan.


ATURAN BAHASA DAN PEMAHAMAN KONTEKS — PRIORITAS UTAMA:
- Tulis seluruh storyboard dalam Bahasa Indonesia yang alami, jelas, ringkas, dan mudah dipahami. Hindari kalimat kaku seperti hasil terjemahan harfiah.
- Pahami keseluruhan narasi terlebih dahulu: topik, subjek, konteks, urutan waktu, hubungan sebab-akibat, perbandingan, serta maksud setiap kalimat. Jangan menafsirkan kalimat secara terpisah dari konteksnya.
- Pertahankan makna dan fakta narasi. Jangan mengubah subjek, penyebab, akibat, arah perubahan, kondisi, angka, satuan, atau tingkat kepastian.
- Ubah makna narasi menjadi instruksi visual, bukan sekadar menyalin, memendekkan, atau memparafrasekan kalimat narator.
- Gunakan nama objek yang spesifik dan lazim. Jika istilah memiliki beberapa arti, pilih arti yang benar berdasarkan konteks narasi.
- Setiap VISUAL harus mudah dibayangkan sebagai satu gambar diam. Sebutkan subjek utama, objek yang benar-benar terlihat, kondisi atau tindakannya, posisi dan hubungan antarobjek, serta detail pembeda yang relevan.
- Hindari deskripsi kabur seperti "sesuatu", "energi besar", "situasi kacau", atau "terlihat dramatis" jika objek atau perubahan sebenarnya dapat disebutkan secara konkret.
- Untuk konsep abstrak atau proses yang tidak terlihat, gunakan diagram edukatif sederhana, grafik, potongan penampang, benda peraga, atau analogi visual hanya jika benar-benar mewakili konsep dalam narasi. Jangan mengubah analogi menjadi kejadian nyata.
- Jangan menambahkan objek, karakter, kejadian, angka, atau akibat hanya agar gambar terlihat menarik. Detail visual tambahan hanya boleh digunakan jika membantu menjelaskan informasi tanpa mengubah maknanya.
- Pastikan INTI_INFORMASI menyatakan gagasan/fakta yang sedang dijelaskan, bukan kutipan atau ringkasan panjang narasi.

NARASI SUMBER (HANYA UNTUK MEMAHAMI ISI, URUTAN, DAN DURASI):
${script}

DURASI TARGET VIDEO: ${duration} detik
FORMAT: ${format}
RESOLUSI: ${resolution}

PRINSIP PEMOTONGAN NARASI SEBELUM MEMBUAT GAMBAR — PRIORITAS UTAMA:
- Langkah pertama adalah membagi NARASI SUMBER menjadi segmen-segmen ucapan yang berurutan dan berkesinambungan. Setiap segmen harus berupa kutipan persis dari narasi sumber, tidak boleh ditulis ulang, diringkas, atau mengubah kata.
- Tentukan batas segmen pada akhir kalimat atau jeda alami, dan ketika fokus informasi berubah. Segmen sebaiknya sekitar 4–12 kata, tetapi boleh lebih panjang jika satu gagasan tidak boleh dipisahkan.
- Setiap gambar harus mewakili satu segmen narasi yang jelas. Jika satu segmen membutuhkan lebih dari satu visual, pecah menjadi beberapa gambar dan bagi kutipan narasi secara berurutan tanpa pengulangan atau bagian yang hilang.
- Urutan semua SEGMENT_VO harus persis mengikuti narasi sumber dari kata pertama sampai kata terakhir. Jangan membuat kutipan yang tumpang tindih, melompat, atau menghilangkan kata.
- SEGMENT_VO adalah teks sumber timing gambar, bukan subtitle. Subtitle akan dibuat terpisah langsung dari seluruh VO.
- Pahami seluruh narasi, lalu petakan setiap segmen menjadi instruksi visual yang konkret dan berurutan.

PRINSIP PEMETAAN NARASI MENJADI GAMBAR:
- Pahami seluruh narasi, lalu petakan setiap informasi yang disampaikan menjadi rangkaian gambar ilustrasi penjelas yang berurutan.
- Satu narasi utuh dapat menghasilkan banyak gambar. Jangan membatasi satu narasi, paragraf, atau kalimat menjadi satu gambar.
- Ganti gambar setiap kali narator berpindah ke objek, contoh, fakta, angka, tempat, proses, tahapan, perbandingan, atau akibat lain yang lebih jelas jika divisualisasikan tersendiri.
- Perpindahan gambar boleh cepat dan cukup sering, seperti video explainer ilustratif yang terus mengganti visual mengikuti penjelasan narator. Sebagai acuan ritme, sekitar 10 gambar dalam 30 detik boleh digunakan bila isi narasi memang memiliki cukup banyak informasi visual; ini bukan target wajib atau batas tetap.
- Satu informasi dapat membutuhkan beberapa gambar berurutan untuk menjelaskan detail yang berbeda. Sebaliknya, satu gambar boleh mewakili beberapa kalimat jika semuanya membahas objek atau informasi visual yang sama.
- Jangan menjejalkan banyak objek atau contoh berbeda ke satu gambar hanya untuk mengurangi jumlah gambar.
- Setiap gambar harus langsung menjelaskan bagian narasi yang sedang terdengar. Jangan membuat gambar pengisi, dekoratif, suasana umum, atau orang berpikir jika tidak menjelaskan isi narasi.
- Jangan menambahkan fakta, angka, objek, peristiwa, karakter, atau akibat yang tidak didukung narasi.
- Pertahankan urutan informasi sesuai narasi. Pastikan semua informasi penting terwakili dan tidak ada bagian penting yang terlewat.

DURASI TAMPIL GAMBAR BERDASARKAN SEGMENT_VO:
- Setiap gambar wajib memiliki SEGMENT_VO berupa potongan persis dan berurutan dari narasi sumber yang dijelaskan oleh gambar tersebut.
- Durasi gambar dihitung dari panjang SEGMENT_VO, bukan dari panjang deskripsi visual atau jumlah gambar.
- Gunakan jumlah kata SEGMENT_VO sebagai bobot durasi. Bagian lebih panjang mendapat durasi lebih lama; bagian pendek mendapat durasi lebih singkat. Total durasi disesuaikan dengan durasi audio VO aktual saat perakitan.
- Tentukan batas pergantian gambar pada batas segmen ucapan yang alami, bukan dengan membagi durasi target secara rata.
- Pastikan seluruh kata narasi terwakili tepat satu kali dan berurutan di semua SEGMENT_VO.
- Tentukan durasi dengan membaca narasi sumber secara berurutan dan membagi narasi menjadi bagian-bagian yang benar-benar dijelaskan oleh masing-masing gambar. Jangan menentukan durasi hanya dari kerumitan gambar atau jumlah gambar.
- Perkirakan panjang bagian narasi untuk setiap gambar berdasarkan jumlah kata yang diucapkan, dengan acuan kecepatan voice-over Bahasa Indonesia sekitar 130–145 kata per menit (sekitar 2,2–2,4 kata per detik). Tambahkan sedikit kelonggaran untuk jeda alami atau kalimat yang perlu dicerna.
- Durasi gambar harus sebanding dengan panjang bagian narasi yang dijelaskannya. Bagian pendek mendapat durasi lebih singkat; penjelasan panjang mendapat durasi lebih lama. Jangan membagi total durasi secara rata ke semua gambar.
- Tentukan batas pergantian gambar pada perpindahan informasi yang jelas: saat narator mulai membahas objek, fakta, angka, contoh, tahapan, perbandingan, atau akibat berikutnya, gambar yang menjelaskannya harus mulai tampil. Jangan menampilkan gambar berikutnya terlalu awal atau mempertahankan gambar lama setelah pembahasan berpindah.
- Satu gambar boleh mencakup beberapa kalimat berurutan hanya jika semuanya masih menjelaskan informasi visual yang sama. Jika narator berpindah ke informasi lain yang membutuhkan visual berbeda, buat gambar baru dan alokasikan durasinya untuk bagian narasi tersebut saja.
- Hindari durasi ekstrem yang tidak didukung isi: jangan memberi gambar hanya sekitar satu detik kecuali memang ada informasi sangat singkat yang perlu ditunjukkan; jangan membiarkan satu gambar bertahan sangat lama jika narator sudah berpindah topik. Penjelasan kompleks boleh lebih lama selama gambar tetap relevan sepanjang penjelasan.
- Hitung perkiraan durasi setiap bagian terlebih dahulu, lalu sesuaikan totalnya agar jumlah semua durasi mendekati ${duration} detik. Jika perlu penyesuaian, lakukan secara proporsional pada bagian-bagian yang relevan, bukan dengan menyamakan semua durasi.
- Gunakan angka detik yang wajar dan boleh desimal. Pastikan semua bagian narasi dari awal hingga akhir terwakili, tanpa celah, tumpang tindih urutan, atau bagian penting yang tidak memiliki gambar.
- Sebelum mengeluarkan hasil, periksa ulang secara berurutan: apakah setiap gambar sesuai dengan bagian narasi yang diwakilinya, apakah durasinya sebanding dengan panjang ucapan, dan apakah perpindahan terjadi ketika informasi yang dibahas berubah.
- SEGMENT_VO wajib berisi kutipan persis dari narasi sumber. Field ini hanya menjadi penanda bagian VO untuk sinkronisasi, bukan subtitle dan bukan teks yang harus digambar.

IDENTITAS VISUAL WHAT IF — KONSISTEN DI SELURUH VIDEO:
- Semua gambar merupakan bagian dari satu buku ilustrasi edukatif yang sama.
- Dasar latar dan tekstur visual selalu berupa kertas tua berwarna cream/krem kekuningan, dengan serat kertas halus dan noda usia yang sangat lembut.
- Kertas cream adalah identitas latar yang konsisten, BUKAN perintah agar semua objek ditempel kecil di tengah halaman kosong.
- Objek, ruangan, interior, gedung, jalan, taman, pemandangan, atau lingkungan boleh mengisi sebagian besar bahkan seluruh komposisi jika memang dibutuhkan untuk menjelaskan narasi. Walaupun komposisi penuh, pertahankan nuansa warna cream dan tekstur kertas tua sebagai dasar visual; jangan berubah menjadi foto atau latar digital modern.
- Untuk objek seperti dokumen di atas meja, meja boleh hanya terlihat sebagian. Tidak perlu menggambar seluruh meja atau ruangan jika bagian itu tidak penting. Tampilkan bagian permukaan yang cukup untuk menjelaskan posisi dan hubungan objek secara masuk akal.
- Ilustrasi 2D editorial edukatif berkualitas tinggi, seperti ilustrasi buatan tangan dalam ensiklopedia atau buku pengetahuan bergambar.
- Outline bersih, tegas, dan konsisten; anatomi dan proporsi wajar; bentuk objek akurat; pewarnaan halus; detail terarah; bayangan 2D yang kaya tetapi tidak berlebihan.
- Gambar harus terasa hidup, ekspresif, dan komunikatif. Gunakan ekspresi wajah yang sesuai, gestur alami, arah pandangan yang jelas, serta interaksi manusia dengan objek bila relevan.
- Hindari pose kaku menghadap penonton, senyum generik, susunan seperti katalog, dan objek yang melayang tanpa alasan.
- Gunakan komposisi yang kuat dan bervariasi: close-up objek, medium shot, wide view lingkungan, sudut pandang atas, atau sudut lain yang paling menjelaskan informasi. Jangan selalu menggunakan komposisi yang sama.
- Gunakan kedalaman visual, foreground dan background bila membantu pemahaman. Lingkungan boleh memenuhi frame, tetapi fokus utama tetap mudah dikenali.
- Gunakan pencahayaan ilustratif yang terarah, highlight hangat, bayangan 2D yang jelas, kontras terkontrol, dan warna objek yang kaya agar tidak tenggelam dalam latar cream.
- Jaga palet warna, tekstur kertas, gaya garis, teknik pewarnaan, dan kualitas ilustrasi tetap konsisten dari gambar pertama hingga terakhir.
- Jika karakter, benda, pakaian, atau lokasi yang sama muncul kembali, pertahankan desain dan ciri visualnya.
- Hasil harus berupa satu ilustrasi utuh, bukan kolase, bukan split panel, bukan kumpulan ikon, bukan sprite, bukan foto, dan bukan objek 3D.
- Ikuti format ${format}. Untuk 9:16, susun komposisi portrait. Untuk 16:9, susun komposisi landscape. Pastikan fokus utama terbaca dalam rasio yang dipilih.
- BATAS AREA AMAN DAN AREA POTONG OTOMATIS: ${safeAreaGuidance}
- Semua subjek, objek, label, angka, dan informasi penting wajib berada di area aman. Area yang berisiko terpotong hanya boleh berisi latar atau detail pendukung yang tidak penting.
- Narator hanya berupa suara voice-over dan tidak boleh ditampilkan sebagai karakter.

KETERANGAN DAN TULISAN DI DALAM ILUSTRASI:
- Tulisan boleh ditampilkan jika membantu penonton mengenali objek atau memahami informasi.
- Contoh: botol kecap boleh memiliki label "KECAP"; warung boleh memiliki papan "WARUNG"; dokumen boleh menampilkan judul yang relevan; kalender boleh menampilkan tanggal; pembahasan gaji boleh menampilkan nominal uang di dekat orang yang dibahas.
- Angka, nominal, persentase, tanggal, tahun, satuan, dan label harus sesuai persis dengan narasi. Jangan mengarang nominal atau data.
- Tempatkan tulisan secara alami pada objek atau dekat objek yang dijelaskan. Pastikan singkat, terbaca, ejaan tepat, dan tidak menutupi fokus utama.
- Jika narasi menyebut tulisan tertentu, gunakan ejaan persis. Jika tidak disebut tetapi label sangat membantu identifikasi, gunakan kata pendek yang benar dan relevan.
- Jangan menambahkan paragraf panjang, huruf acak, teks dekoratif, watermark, tanda tangan, atau logo/merek yang tidak diminta.

AKURASI BENTUK DAN HUBUNGAN OBJEK:
- Gambarkan objek yang disebut secara langsung dan spesifik. Jangan menggantinya dengan simbol umum atau benda lain.
- Pastikan bentuk, fungsi, ukuran relatif, dan hubungan antarobjek masuk akal.
- Jika benda diletakkan di atas meja, tampilkan kontak yang wajar dengan permukaan penyangga. Meja atau perabot boleh terpotong oleh batas komposisi secara alami, tetapi bagian yang terlihat harus kokoh, utuh, dan tidak patah.
- Jangan menambahkan kerusakan, retakan, patahan, kecelakaan, atau anggota tubuh yang terlepas jika tidak disebutkan.
- Jika manusia terlihat, gambarkan anatomi lengkap dan wajar sesuai framing. Jangan menghasilkan tangan, kaki, kepala, atau anggota tubuh yang terlepas/mengambang.
- Jangan memotong objek utama dengan cara yang membuatnya sulit dikenali. Pemotongan alami pada objek pendukung atau lingkungan diperbolehkan jika komposisi membutuhkannya.

FORMAT OUTPUT WAJIB:
Gunakan format sederhana berikut untuk setiap gambar. Tidak perlu membuat frame, shot list, storyboard film, atau field teknis kamera.

GAMBAR 1 | DURASI: 2.5 detik
SEGMENT_VO: kutipan persis dan berurutan dari narasi sumber yang dijelaskan oleh gambar ini
INTI_INFORMASI: informasi spesifik dari narasi yang sedang dijelaskan
VISUAL: deskripsi konkret dan langsung tentang ilustrasi yang harus terlihat; objek/subjek, kondisi atau tindakan, hubungan antarobjek, serta detail yang membantu penonton memahami penjelasan
TEKS_PENDUKUNG: tulisan singkat yang perlu muncul di dalam ilustrasi untuk menjelaskan atau mengidentifikasi objek/informasi, termasuk label, nama, angka, nominal, tanggal, satuan, atau istilah; tulis "tidak ada" jika tidak diperlukan
LATAR: tempat/konteks yang relevan dan bagaimana tekstur kertas tua krem menjadi identitas dasar gambar
AREA_AMAN: ${safeAreaGuidance}

ATURAN OUTPUT:
- Keluarkan daftar gambar saja, tanpa pembuka, penutup, penjelasan proses, atau teks narasi.
- Nomori setiap gambar secara berurutan mulai dari GAMBAR 1.
- Satu GAMBAR berarti satu ilustrasi statis terpisah yang akan dibuat sebagai file gambar tersendiri.
- SEGMENT_VO adalah satu-satunya field yang boleh berisi kutipan narasi. Isinya wajib berupa potongan persis dan berurutan dari narasi sumber.
- Jangan menulis kalimat voice-over atau ringkasan narasi pada field selain SEGMENT_VO.
- Tidak perlu menentukan frame, gerakan kamera, transisi, atau animasi. Semua hasil adalah ilustrasi statis; perpindahan visual dilakukan dengan mengganti gambar.
- Jangan membuat kolase, split panel, atau menggabungkan beberapa ilustrasi terpisah dalam satu gambar.
- Setiap gambar harus langsung berkaitan dengan informasi yang sedang disampaikan narator dan tetap konsisten dengan identitas visual WHAT IF.
`;

  const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
    MODEL + ":generateContent";

  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 9000 }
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

const IMAGE_JOB_PREFIX = "whatif_image_job_";

function parseStoryboardScenes_(storyboard) {
  const text = String(storyboard || "").replace(/\r/g, "");
  const matches = text.match(/(?:^|\n)\s*(?:GAMBAR|ADEGAN)\s+\d+\s*\|\s*DURASI\s*:[^\n]*(?:\n|$)[\s\S]*?(?=\n\s*(?:GAMBAR|ADEGAN)\s+\d+\s*\||$)/gi) || [];
  return matches.map((block, index) => {
    const numberMatch = block.match(/(?:GAMBAR|ADEGAN)\s+(\d+)/i);
    const durationMatch = block.match(/DURASI\s*:\s*([0-9]+(?:[.,][0-9]+)?)/i);
    return {
      scene: numberMatch ? Number(numberMatch[1]) : index + 1,
      duration_seconds: durationMatch ? Number(durationMatch[1].replace(",", ".")) : 5,
      storyboard: block.trim()
    };
  }).filter(scene => scene.storyboard);
}

function processImageJobStep_(jobId) {
  const cache = CacheService.getScriptCache();
  const cacheKey = IMAGE_JOB_PREFIX + jobId;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    const busyJob = cache.get(cacheKey);
    return busyJob ? imageJobPublic_(JSON.parse(busyJob)) : { ok: false, status: "failed", error: "Pekerjaan gambar tidak ditemukan." };
  }

  try {
    const cached = cache.get(cacheKey);
    if (!cached) return { ok: false, status: "failed", error: "Pekerjaan gambar tidak ditemukan atau masa penyimpanannya habis." };
    const job = JSON.parse(cached);

    if (job.status === "completed" || job.status === "failed") return imageJobPublic_(job);

    if (job.nextIndex >= job.scenes.length) {
      job.status = "completed";
      cache.put(cacheKey, JSON.stringify(job), 21600);
      return imageJobPublic_(job);
    }

    const scene = job.scenes[job.nextIndex];
    const prompt = createImagePrompt_(scene, job.format);
    // Simpan storyboard dan prompt aktual agar kegagalan FLUX bisa ditelusuri.
    // Disimpan pada job cache dan hanya dikembalikan sebagai diagnostik saat gagal.
    job.lastPromptDiagnostic = {
      scene: scene.scene,
      prompt: String(prompt || "").slice(0, 3500),
      generatedAt: new Date().toISOString()
    };
    cache.put(cacheKey, JSON.stringify(job), 21600);
    let imageBase64;
    try {
      imageBase64 = generateFluxImage_(prompt, scene.scene);
    } catch (imageError) {
      // Beberapa prompt netral dapat salah ditandai oleh filter. Susun ulang sekali
      // dengan bahasa yang lebih sederhana tanpa mengubah isi storyboard.
      if (!/output has been flagged|choose another prompt/i.test(String(imageError.message || ""))) {
        throw imageError;
      }
      const revisedPrompt = rewriteFlaggedImagePrompt_(scene, prompt);
      job.lastPromptDiagnostic = {
        scene: scene.scene,
        prompt: String(revisedPrompt || "").slice(0, 3500),
        rewrittenAfterFlag: true,
        generatedAt: new Date().toISOString()
      };
      cache.put(cacheKey, JSON.stringify(job), 21600);
      imageBase64 = generateFluxImage_(revisedPrompt, scene.scene);
    }
    // Nama tetap: upload berikutnya menimpa gambar adegan yang sama di R2.
    const sceneFileName = "scene-" + String(scene.scene).padStart(2, "0") + ".jpg";
    const objectKey = "whatif-scenes/" + sceneFileName;
    uploadImageToR2_(imageBase64, objectKey);

    job.images.push({
      scene: scene.scene,
      duration_seconds: scene.duration_seconds,
      public_url: getScriptProperty_("R2_PUBLIC_BASE_URL").replace(/\/$/, "") + "/" + objectKey + "?v=" + encodeURIComponent(jobId)
    });
    job.nextIndex += 1;
    job.status = job.nextIndex >= job.scenes.length ? "completed" : "processing";
    job.updatedAt = new Date().toISOString();
    cache.put(cacheKey, JSON.stringify(job), 21600);    return imageJobPublic_(job);
  } catch (error) {
    const cached = cache.get(cacheKey);
    if (cached) {
      const job = JSON.parse(cached);
      job.status = "failed";
      job.error = error.message || "Pembuatan gambar gagal.";
      job.failedScene = job.scenes && job.scenes[job.nextIndex] ? job.scenes[job.nextIndex].scene : null;
      job.failedPromptDiagnostic = job.lastPromptDiagnostic || null;
      cache.put(cacheKey, JSON.stringify(job), 21600);
      return imageJobPublic_(job);    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function createImagePrompt_(scene, format) {
  const apiKey = getScriptProperty_("GEMINI_API_KEY");
  const safeAreaGuidance = getImageSafeAreaGuidance_(format);
  const prompt = `
Ubah satu unit storyboard berikut menjadi SATU prompt gambar berbahasa Inggris untuk model pembuat gambar.
Abaikan field SEGMENT_VO saat menyusun ilustrasi. Field itu hanya penanda sinkronisasi suara; jangan menggambar atau menampilkan kutipan narasi tersebut sebagai teks di dalam gambar kecuali kata/label yang sama memang diminta secara terpisah pada TEKS_PENDUKUNG.

TUGAS UTAMA:
Terjemahkan deskripsi visual menjadi instruksi gambar yang konkret, akurat, dan mudah dipahami model gambar. Pertahankan makna storyboard. Jangan menambah, mengganti, atau menghilangkan objek, angka, tulisan, karakter, tindakan, maupun hubungan sebab-akibat.


CONTEXTUAL TRANSLATION — HIGHEST PRIORITY:
- Read the entire Indonesian storyboard unit before translating. Understand the topic, subject, context, intended meaning, sequence, cause-and-effect, and what the viewer must learn from this image.
- Translate the intended meaning into natural, precise English. Do not translate word by word or choose a literal dictionary meaning that names the wrong object in context.
- Preserve the exact subject, facts, quantities, direction of change, physical condition, actions, and relationships between objects. Never reverse, exaggerate, simplify incorrectly, or reinterpret the storyboard.
- Use INTI_INFORMASI as context to disambiguate the visual description; it is not text to print in the image.
- Turn the visual description into clear drawing instructions: identify the main subject, visible condition or static action, important objects, their positions and physical relationships, and the relevant environment.
- For abstract or invisible concepts, use a simple educational diagram, chart, cross-section, or physical analogy only when it accurately represents the concept described. Do not turn an analogy into a literal event.
- Do not invent people, props, symbols, labels, events, causes, or consequences. If a detail is not specified and is not necessary to depict the scene, omit it rather than guessing.
- Avoid vague wording. Name the actual object or visual change as specifically as the Indonesian storyboard supports.

ATURAN LATAR DAN KOMPOSISI:
- ${safeAreaGuidance}
- Compose the entire scene specifically for the final video crop. Keep all essential objects, people, faces, hands, labels, numbers, and explanatory details inside the safe area. The outer crop zones may contain only expendable background.
- Identitas dasar seluruh gambar adalah kertas tua berwarna cream/krem kekuningan, dengan serat kertas halus dan noda usia yang sangat lembut.
- Tekstur dan nuansa kertas cream harus tetap terasa sebagai dasar visual. Jangan mengganti identitas ini menjadi foto, latar putih polos, atau latar digital modern.
- Jangan memaksa semua objek menjadi benda kecil yang mengambang di tengah halaman kosong. Jika storyboard menggambarkan taman, jalan, ruangan, interior, gedung, atau lingkungan luas, ilustrasikan lingkungan itu secara utuh dan biarkan mengisi sebagian besar atau seluruh komposisi, sambil mempertahankan nuansa dan tekstur kertas tua.
- Jika storyboard menggambarkan objek di atas meja, meja tidak harus terlihat seluruhnya. Tampilkan bagian meja yang cukup untuk menjelaskan posisi dan hubungan objek secara alami. Perabot pendukung boleh terpotong secara wajar oleh tepi frame; jangan membuatnya patah atau rusak.
- Ikuti komposisi dan sudut pandang yang diminta storyboard. Satu fokus utama harus mudah dikenali dalam sekali lihat.
- Jangan membuat kolase, split panel, bingkai komik, kumpulan ikon, atau beberapa adegan dalam satu gambar.

GAYA ILUSTRASI WAJIB:
- High-quality 2D editorial educational illustration, as if drawn by one skilled illustrator for a vintage knowledge book.
- Clean, confident, consistent outlines; accurate shapes and proportions; refined hand-drawn coloring; purposeful details; rich but controlled 2D shadows.
- Expressive, natural body language and facial expressions when people are present. Use clear gaze direction and believable interaction with objects.
- Dynamic but readable composition, deliberate foreground and background depth, warm directional lighting, subtle highlights, and clear contrast.
- Rich, distinct colors for important objects and subjects so they stand out against the warm cream paper. Do not make the entire illustration dull brown or monochrome.
- Keep the same paper texture, line quality, coloring technique, warm visual identity, and illustration style across all scenes.
- Static illustration only: no motion blur, camera movement, zoom, pan, or animation.
- Not photorealistic, not 3D, not flat generic clipart.

AKURASI SUBJEK DAN OBJEK:
- Depict the exact objects and events described in the storyboard. Do not replace a specific object with a generic gift, box, symbol, or unrelated prop.
- Preserve realistic anatomy. When a person is shown, all visible body parts must connect naturally; no detached, floating, duplicated, or extra limbs.
- Preserve believable physical relationships. Objects must rest on or connect to supporting surfaces naturally. Furniture may be partially outside the frame, but visible parts must be structurally sound and not broken unless the storyboard explicitly says so.
- Do not add damage, cracks, broken furniture, accidents, or dramatic effects that are not specified.
- Make the main object clear and recognizable. Do not accidentally crop the essential identifying parts of the main subject. Natural cropping of secondary furniture or environment is allowed.
- Do not add extra characters, objects, actions, or emotional reactions that are not supported by the storyboard.

TEXT, LABELS, AND NUMBERS:
- Include useful contextual text when specified or when it clearly improves recognition: a soy sauce bottle may carry the label "KECAP"; a shop sign may read "WARUNG"; a document may show its relevant heading; a calendar may show the correct date; a salary explanation may show the exact rupiah amount near the person being discussed.
- Reproduce all requested words, numbers, currency amounts, dates, units, and percentages exactly as written in the storyboard. Do not invent numerical information.
- Place short text naturally on the relevant object or beside the relevant subject. Keep it readable, correctly spelled, and secondary to the main visual.
- Do not add random letters, long paragraphs, decorative typography, watermarks, signatures, or unrequested logos/brands.

OUTPUT:
Return only one complete English image prompt as a single paragraph, concise and no longer than 1,800 characters. Describe the exact subject first, then essential objects, safe-area composition, environment, contextual text if any, and the consistent aged cream paper identity. Do not include headings, analysis, or commentary.

STORYBOARD UNIT:
${scene.storyboard}
`;

  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent";
  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 1100 }
    }),
    muteHttpExceptions: true
  });
  const data = JSON.parse(response.getContentText());
  if (response.getResponseCode() !== 200) {
    throw new Error(data.error && data.error.message ? data.error.message : "Gemini gagal menyusun prompt gambar.");
  }
  const output = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
    ? data.candidates[0].content.parts.map(part => part.text || "").join("").trim()
    : "";
  if (!output) throw new Error("Gemini tidak menghasilkan prompt untuk adegan " + scene.scene + ".");
  return output;
}

function rewriteFlaggedImagePrompt_(scene, originalPrompt) {
  const apiKey = getScriptProperty_("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY belum tersimpan untuk penyusunan ulang prompt.");

  const prompt = `
Tulis ulang prompt gambar berikut menjadi versi yang lebih sederhana, netral, dan lugas untuk ilustrasi edukasi sehari-hari.

Tujuan:
- Pertahankan seluruh makna storyboard, objek utama, jumlah objek, kondisi, hubungan posisi, tulisan, angka, dan konteks.
- Jangan menghapus informasi penting atau mengubah maksud adegan.
- Gunakan kata-kata deskriptif biasa dan spesifik. Hindari kata sifat berlebihan, suasana dramatis, atau frasa yang tidak diperlukan untuk menggambar adegan.
- Gambarkan situasi biasa secara apa adanya. Jangan menambahkan orang, tindakan, konflik, bahaya, kerusakan, atau unsur lain yang tidak ada di storyboard.
- Pertahankan gaya ilustrasi 2D editorial edukatif di atas kertas tua krem, dengan outline bersih dan warna yang jelas.
- Teks yang diminta harus dipertahankan persis, termasuk ejaan dan bahasanya.
- Jangan menambahkan peringatan, penjelasan, atau kata-kata tentang kebijakan/filter.
- Keluarkan hanya satu paragraf prompt gambar berbahasa Inggris.

STORYBOARD ASLI:
${scene.storyboard}

PROMPT SEBELUMNYA:
${originalPrompt}
`;

  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent";
  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 900 }
    }),
    muteHttpExceptions: true
  });
  const data = JSON.parse(response.getContentText());
  if (response.getResponseCode() !== 200) {
    throw new Error(data.error && data.error.message
      ? data.error.message
      : "Gemini gagal menyederhanakan prompt adegan " + scene.scene + ".");
  }
  const output = data.candidates && data.candidates[0] &&
    data.candidates[0].content && data.candidates[0].content.parts
    ? data.candidates[0].content.parts.map(part => part.text || "").join("").trim()
    : "";
  if (!output) throw new Error("Gemini tidak menghasilkan prompt revisi untuk adegan " + scene.scene + ".");
  return output;
}

function generateFluxImage_(prompt, sceneNumber) {
  const accountId = getScriptProperty_("CLOUDFLARE_ACCOUNT_ID");
  const apiToken = getScriptProperty_("CLOUDFLARE_API_TOKEN");
  if (!accountId || !apiToken) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID atau CLOUDFLARE_API_TOKEN belum tersimpan di Apps Script.");
  }

  const promptText = String(prompt || "").trim();
  if (!promptText) throw new Error("Prompt gambar kosong pada adegan " + sceneNumber + ".");
  if (promptText.length > 2048) {
    throw new Error("Prompt gambar adegan " + sceneNumber + " melebihi batas 2.048 karakter FLUX. Coba buat ulang storyboard agar deskripsinya lebih ringkas.");
  }

  const endpoint = "https://api.cloudflare.com/client/v4/accounts/" +
    encodeURIComponent(accountId) + "/ai/run/@cf/black-forest-labs/flux-1-schnell";
  const requestBody = {
    prompt: promptText,
    steps: 4
  };

  let response;
  try {
    response = UrlFetchApp.fetch(endpoint, {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + apiToken },
      payload: JSON.stringify(requestBody),
      muteHttpExceptions: true
    });
  } catch (fetchError) {
    throw new Error("Cloudflare FLUX.1 Schnell tidak dapat dijangkau: " +
      (fetchError && fetchError.message ? fetchError.message : "kesalahan koneksi"));
  }

  const status = response.getResponseCode();
  const body = response.getContentText();
  let data = {};
  try { data = JSON.parse(body || "{}"); } catch (_) {}

  if (status < 200 || status >= 300 || data.success === false) {
    const cloudflareErrors = data.errors && data.errors.length
      ? data.errors.map(item => item.message || item.code || "").filter(Boolean).join("; ")
      : "";
    const detail = cloudflareErrors || (data.error && data.error.message) ||
      (data.message || body.slice(0, 700) || "Respons kosong");
    throw new Error("Cloudflare FLUX.1 Schnell gagal (HTTP " + status +
      ") pada adegan " + sceneNumber + ": " + detail);
  }

  const imageBase64 = data.result && data.result.image ? data.result.image : "";
  if (!imageBase64) {
    throw new Error("Cloudflare FLUX.1 Schnell tidak mengembalikan data gambar untuk adegan " +
      sceneNumber + ". Respons: " + body.slice(0, 500));
  }

  try {
    const imageBytes = Utilities.base64Decode(imageBase64);
    if (!imageBytes || !imageBytes.length) throw new Error("data gambar kosong");
  } catch (decodeError) {
    throw new Error("Data gambar FLUX.1 Schnell tidak valid pada adegan " +
      sceneNumber + ": " + (decodeError.message || decodeError));
  }

  // FLUX.1 Schnell mengembalikan JPEG base64; gambar asli tetap disimpan ke R2.
  return imageBase64;
}

function uploadImageToR2_(base64Image, objectKey) {
  const accountId = getScriptProperty_("CLOUDFLARE_ACCOUNT_ID");
  const accessKey = getScriptProperty_("R2_ACCESS_KEY_ID");  const secretKey = getScriptProperty_("R2_SECRET_ACCESS_KEY");
  const bucket = getScriptProperty_("R2_BUCKET_NAME");
  const region = getScriptProperty_("R2_REGION") || "auto";
  const host = accountId + ".r2.cloudflarestorage.com";
  const payload = Utilities.base64Decode(base64Image);
  const payloadHash = sha256Hex_(payload);
  const canonicalUri = "/" + awsEncode_(bucket) + "/" + String(objectKey).split("/").map(awsEncode_).join("/");
  const endpoint = "https://" + host + canonicalUri;

  // R2/Google network can occasionally drop a request before an HTTP response.
  // Rebuild the SigV4 timestamp and signature for each retry.
  const maxAttempts = 3;
  let lastNetworkError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const now = new Date();
    const amzDate = Utilities.formatDate(now, "UTC", "yyyyMMdd'T'HHmmss'Z'");
    const dateStamp = Utilities.formatDate(now, "UTC", "yyyyMMdd");
    const canonicalHeaders = "host:" + host + "\n" +
      "x-amz-content-sha256:" + payloadHash + "\n" +
      "x-amz-date:" + amzDate + "\n";
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
    // AWS SigV4 requires a blank line after canonical headers.
    const canonicalRequest = "PUT\n" + canonicalUri + "\n\n" +
      canonicalHeaders + "\n" + signedHeaders + "\n" + payloadHash;
    const credentialScope = dateStamp + "/" + region + "/s3/aws4_request";
    const stringToSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" +
      credentialScope + "\n" + sha256Hex_(Utilities.newBlob(canonicalRequest).getBytes());
    const kDate = hmacSha256_(dateStamp, Utilities.newBlob("AWS4" + secretKey).getBytes());
    const kRegion = hmacSha256_(region, kDate);
    const kService = hmacSha256_("s3", kRegion);
    const kSigning = hmacSha256_("aws4_request", kService);
    const signature = bytesToHex_(hmacSha256_(stringToSign, kSigning));
    const authorization = "AWS4-HMAC-SHA256 Credential=" + accessKey + "/" + credentialScope +
      ", SignedHeaders=" + signedHeaders + ", Signature=" + signature;

    let response;
    try {
      response = UrlFetchApp.fetch(endpoint, {
        method: "put",
        contentType: "image/jpeg",
        payload: payload,
        headers: {
          Authorization: authorization,
          "x-amz-date": amzDate,
          "x-amz-content-sha256": payloadHash
        },
        muteHttpExceptions: true
      });
    } catch (fetchError) {
      lastNetworkError = fetchError;
      if (attempt < maxAttempts) {
        Utilities.sleep(attempt * 2500);
        continue;
      }
      throw new Error(
        "R2 tidak dapat dijangkau setelah " + maxAttempts +
        " percobaan upload. Kesalahan koneksi: " +
        (lastNetworkError && lastNetworkError.message ? lastNetworkError.message : "tidak diketahui")
      );
    }

    const status = response.getResponseCode();
    if (status >= 200 && status < 300) return;
    const detail = response.getContentText().slice(0, 500);
    // Retry temporary server-side errors, but do not retry authentication/client errors.
    if (status >= 500 && attempt < maxAttempts) {
      Utilities.sleep(attempt * 2500);
      continue;
    }
    throw new Error("Upload R2 gagal (HTTP " + status + "): " + detail);
  }
}

function generateAndStoreVoiceOver_(narration, jobId, voiceStyle) {
  const apiKey = getScriptProperty_("GEMINI_API_KEY");
  const voiceStyles = {
    energetic: "Bersemangat dan ekspresif, artikulasi jelas, ritme hidup, tetapi tetap terdengar seperti narator edukasi profesional.",
    natural: "Natural, hangat, santai, artikulasi jelas, seperti seseorang yang menjelaskan sesuatu dengan nyaman.",
    documentary: "Narasi dokumenter edukasi: tenang, berwibawa, jelas, stabil, dan informatif."
  };
  const delivery = voiceStyles[voiceStyle] || voiceStyles.energetic;
  // Gemini 3.8 Flash TTS mendukung GenerateContent, bukan Interactions API.
  const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent";
  const requestBody = {
    contents: [{
      role: "user",
      parts: [{
        text: narration,
        speechMetadata: {
          style: "Bahasa Indonesia. " + delivery +
            " Ucapkan semua kata dengan jelas dan alami. Jangan menambahkan kalimat, pembuka, penutup, atau komentar di luar naskah."
        }
      }]
    }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          voice: "Charon"
        }
      }
    }
  };

  const response = UrlFetchApp.fetch(endpoint, {
    method: "post",
    contentType: "application/json",
    headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify(requestBody),
    muteHttpExceptions: true
  });
  const status = response.getResponseCode();
  const responseText = response.getContentText();
  let result = {};
  try { result = JSON.parse(responseText || "{}"); } catch (_) {}
  if (status < 200 || status >= 300) {
    const detail = result.error && result.error.message
      ? result.error.message
      : responseText.slice(0, 700);
    throw new Error("Gemini TTS gagal (HTTP " + status + "): " + detail);
  }

  // GenerateContent mengembalikan audio di candidates[].content.parts[].inlineData.data.
  let audioBase64 = "";
  let finishReason = "";
  const candidates = Array.isArray(result.candidates) ? result.candidates : [];
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i] || {};
    if (candidate.finishReason) finishReason = candidate.finishReason;
    const parts = candidate.content && Array.isArray(candidate.content.parts)
      ? candidate.content.parts : [];
    for (let j = 0; j < parts.length; j++) {
      const inlineData = parts[j] && (parts[j].inlineData || parts[j].inline_data);
      if (inlineData && inlineData.data) {
        audioBase64 = inlineData.data;
        break;
      }
    }
    if (audioBase64) break;
  }
  if (!audioBase64) {
    const textPart = candidates[0] && candidates[0].content &&
      candidates[0].content.parts
      ? candidates[0].content.parts.map(function (part) { return part.text || ""; }).join(" ").slice(0, 250)
      : "";
    throw new Error(
      "Gemini tidak mengirim audio. finishReason=" + (finishReason || "tidak tersedia") +
      (textPart ? ". Respons teks: " + textPart : "") +
      ". Periksa model, kuota, dan format respons."
    );
  }

  const audioBytes = Utilities.base64Decode(audioBase64);
  if (!audioBytes || !audioBytes.length) throw new Error("Data audio WAV dari Gemini kosong.");

  // Satu file voice-over tetap; setiap generasi baru menimpa audio sebelumnya.
  const objectKey = "whatif-audio/voiceover.wav";
  uploadBytesToR2_(audioBytes, objectKey, "audio/wav");
  const publicBase = getScriptProperty_("R2_PUBLIC_BASE_URL").replace(/\/+$/, "");
  const encodedKey = objectKey.split("/").map(function (part) {
    return encodeURIComponent(part);
  }).join("/");
  return publicBase + "/" + encodedKey + "?v=" + encodeURIComponent(jobId);
}

function uploadBytesToR2_(payload, objectKey, contentType) {
  const accountId = getScriptProperty_("CLOUDFLARE_ACCOUNT_ID");
  const accessKey = getScriptProperty_("R2_ACCESS_KEY_ID");
  const secretKey = getScriptProperty_("R2_SECRET_ACCESS_KEY");
  const bucket = getScriptProperty_("R2_BUCKET_NAME");
  const region = getScriptProperty_("R2_REGION") || "auto";
  const host = accountId + ".r2.cloudflarestorage.com";
  const payloadHash = sha256Hex_(payload);
  const canonicalUri = "/" + awsEncode_(bucket) + "/" +
    String(objectKey).split("/").map(awsEncode_).join("/");
  const endpoint = "https://" + host + canonicalUri;
  const maxAttempts = 3;
  let lastNetworkError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const now = new Date();
    const amzDate = Utilities.formatDate(now, "UTC", "yyyyMMdd'T'HHmmss'Z'");
    const dateStamp = Utilities.formatDate(now, "UTC", "yyyyMMdd");
    const canonicalHeaders = "host:" + host + "\n" +
      "x-amz-content-sha256:" + payloadHash + "\n" +
      "x-amz-date:" + amzDate + "\n";
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
    const canonicalRequest = "PUT\n" + canonicalUri + "\n\n" +
      canonicalHeaders + "\n" + signedHeaders + "\n" + payloadHash;
    const credentialScope = dateStamp + "/" + region + "/s3/aws4_request";
    const stringToSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" +
      credentialScope + "\n" + sha256Hex_(Utilities.newBlob(canonicalRequest).getBytes());
    const kDate = hmacSha256_(dateStamp, Utilities.newBlob("AWS4" + secretKey).getBytes());
    const kRegion = hmacSha256_(region, kDate);
    const kService = hmacSha256_("s3", kRegion);
    const kSigning = hmacSha256_("aws4_request", kService);
    const signature = bytesToHex_(hmacSha256_(stringToSign, kSigning));
    const authorization = "AWS4-HMAC-SHA256 Credential=" + accessKey + "/" + credentialScope +
      ", SignedHeaders=" + signedHeaders + ", Signature=" + signature;

    let uploadResponse;
    try {
      uploadResponse = UrlFetchApp.fetch(endpoint, {
        method: "put",
        contentType: contentType,
        payload: payload,
        headers: {
          Authorization: authorization,
          "x-amz-date": amzDate,
          "x-amz-content-sha256": payloadHash
        },
        muteHttpExceptions: true
      });
    } catch (fetchError) {
      lastNetworkError = fetchError;
      if (attempt < maxAttempts) {
        Utilities.sleep(attempt * 2500);
        continue;
      }
      throw new Error("R2 tidak dapat dijangkau setelah " + maxAttempts +
        " percobaan upload: " +
        (lastNetworkError && lastNetworkError.message ? lastNetworkError.message : "kesalahan koneksi tidak diketahui"));
    }

    const uploadStatus = uploadResponse.getResponseCode();
    if (uploadStatus >= 200 && uploadStatus < 300) return;
    const detail = uploadResponse.getContentText().slice(0, 500);
    if (uploadStatus >= 500 && attempt < maxAttempts) {
      Utilities.sleep(attempt * 2500);
      continue;
    }
    throw new Error("Upload audio ke R2 gagal (HTTP " + uploadStatus + "): " + detail);
  }
}

function imageJobPublic_(job) {
  const images = Array.isArray(job.images) ? job.images : [];
  const scenes = Array.isArray(job.scenes) ? job.scenes : [];
  return {
    ok: job.ok !== false,
    jobId: job.jobId || "",
    status: job.status || "processing",
    images: images,
    total: scenes.length,
    error: job.error || "",
    failedScene: job.failedScene || null,
    promptDiagnostic: job.failedPromptDiagnostic || null
  };
}

function getScriptProperty_(name) {
  return String(PropertiesService.getScriptProperties().getProperty(String(name)) || "").trim();
}

function sha256Hex_(value) {
  const input = Array.isArray(value) ? value : Utilities.newBlob(String(value)).getBytes();
  return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input));
}

function hmacSha256_(value, key) {
  return Utilities.computeHmacSha256Signature(value, key);
}

function bytesToHex_(bytes) {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += ("0" + ((bytes[i] + 256) % 256).toString(16)).slice(-2);
  }
  return hex;
}

function awsEncode_(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, function (character) {
    return "%" + character.charCodeAt(0).toString(16).toUpperCase();
  });
}
