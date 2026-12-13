const MODEL = "gemini-3.5-flash-lite";
const STORYBOARD_CACHE_PREFIX = "whatif_storyboard_job_";
const GROUPING_CACHE_PREFIX = "whatif_grouping_job_";
const VOICEOVER_CACHE_PREFIX = "whatif_voiceover_job_";
const TRANSCRIPTION_CACHE_PREFIX = "whatif_transcription_job_";
const TRANSCRIPTION_RESULT_PREFIX = "whatif_transcription_result_";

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

  if (action === "projectLoad") {
    try {
      return jsonp_(callback, loadActiveProject_());
    } catch (projectError) {
      return jsonp_(callback, { ok: false, error: projectError.message || "Gagal memuat progres WHAT IF." });
    }
  }

  if (action === "motionStart") {
    try {
      const result = startSceneMotion_({
        jobId: String(params.jobId || ""),
        sceneNumber: Number(params.sceneNumber || 0),
        imageUrl: String(params.imageUrl || ""),
        duration: Number(params.duration || 5),
        width: Number(params.width || 720),
        height: Number(params.height || 1280),
        motion: String(params.motion || "zoom_in")
      });
      return jsonp_(callback, result);
    } catch (motionError) {
      return jsonp_(callback, { ok: false, status: "failed", error: motionError.message || "Gagal memulai animasi adegan." });
    }
  }

  if (action === "motionStatus") {
    try {
      return jsonp_(callback, getSceneMotionStatus_(String(params.jobId || "")));
    } catch (motionStatusError) {
      return jsonp_(callback, { ok: false, status: "failed", error: motionStatusError.message || "Gagal membaca status animasi." });
    }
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

  if (action === "groupingStatus") {
    const jobId = String(params.jobId || "");
    if (!/^gr_[0-9]+_[0-9]+$/.test(jobId)) return jsonp_(callback, { ok: false, status: "failed", error: "ID pengelompokan tidak valid." });
    const cached = CacheService.getScriptCache().get(GROUPING_CACHE_PREFIX + jobId);
    return jsonp_(callback, cached ? JSON.parse(cached) : { ok: true, status: "queued", message: "Menunggu Apps Script memulai pengelompokan." });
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

  if (action === "transcriptionStart") {
    const jobId = String(params.jobId || "");
    const audioUrl = String(params.audioUrl || "").trim();
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) {
      return jsonp_(callback, { ok: false, status: "failed", error: "ID pekerjaan transkripsi tidak valid." });
    }
    try {
      validateTranscriptionAudioUrl_(audioUrl, jobId);
      startTranscriptionWorkflow_(jobId, audioUrl);
      return jsonp_(callback, { ok: true, status: "queued", jobId: jobId, message: "Permintaan transkripsi diterima Apps Script." });
    } catch (startError) {
      return jsonp_(callback, { ok: false, status: "failed", jobId: jobId, error: startError.message || "Gagal mengirim pekerjaan ke GitHub Actions." });
    }
  }

  if (action === "transcriptionStatus") {
    const jobId = String(params.jobId || "");
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) {
      return jsonp_(callback, { ok: false, status: "failed", error: "ID pekerjaan transkripsi tidak valid." });
    }
    try {
      return jsonp_(callback, getTranscriptionStatus_(jobId));
    } catch (transcriptionError) {
      return jsonp_(callback, { ok: false, status: "failed", error: transcriptionError.message || "Gagal membaca hasil transkripsi." });
    }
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

      if (!script && (!groups || !groups.length)) throw new Error("Narasi atau kelompok timestamp masih kosong.");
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

    if (body.type === "saveProject") {
      const saved = saveActiveProject_(body.data || {});
      return ContentService.createTextOutput(JSON.stringify(saved))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (body.type === "transcriptionStart") {
      const jobId = String(body.jobId || "");
      const audioUrl = String(body.audioUrl || "").trim();
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) throw new Error("ID pekerjaan transkripsi tidak valid.");
      validateTranscriptionAudioUrl_(audioUrl, jobId);
      startTranscriptionWorkflow_(jobId, audioUrl);
      return ContentService.createTextOutput("TRANSCRIPTION_JOB_RECEIVED")
        .setMimeType(ContentService.MimeType.TEXT);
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
      const setVoiceStage = function(stage, message) {
        cache.put(cacheKey, JSON.stringify({ ok: true, status: "processing", jobId: jobId, stage: stage, message: message }), 21600);
      };
      setVoiceStage("accepted", "Apps Script menerima pekerjaan voice-over.");
      try {
        // WHAT IF hanya menyimpan satu voice-over aktif; hapus file lama sebelum membuat yang baru.
        setVoiceStage("cleanup_r2", "Menghapus voice-over lama di R2.");
        clearR2Prefix_("whatif-audio/");
        setVoiceStage("gemini_tts", "Mengirim narasi ke Gemini TTS.");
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

    if (body.type === "groupCues") {
      const jobId = String(body.jobId || "");
      const cues = Array.isArray(body.cues) ? body.cues : [];
      if (!/^gr_[0-9]+_[0-9]+$/.test(jobId)) throw new Error("ID pengelompokan tidak valid.");
      if (!cues.length || cues.length > 180) throw new Error("Jumlah timestamp harus 1 sampai 180.");
      const normalized = cues.map((cue, index) => ({ start: Number(cue.start), end: Number(cue.end), text: String(cue.text || "").trim(), index: index }));
      if (normalized.some(cue => !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.end <= cue.start || !cue.text)) throw new Error("Data timestamp tidak lengkap atau tidak valid.");
      const cache = CacheService.getScriptCache();
      const cacheKey = GROUPING_CACHE_PREFIX + jobId;
      cache.put(cacheKey, JSON.stringify({ ok: true, status: "processing", jobId: jobId }), 21600);
      try {
        const groups = generateCueGroups_(normalized);
        cache.put(cacheKey, JSON.stringify({ ok: true, status: "completed", jobId: jobId, groups: groups }), 21600);
      } catch (groupError) {
        cache.put(cacheKey, JSON.stringify({ ok: false, status: "failed", jobId: jobId, error: groupError.message || "AI gagal mengelompokkan timestamp." }), 21600);
      }
      return ContentService.createTextOutput("GROUPING_JOB_RECEIVED").setMimeType(ContentService.MimeType.TEXT);
    }

    if (body.type === "storyboard") {
      const jobId = String(body.jobId || "");
      const script = String(body.script || "").trim();
      const groups = Array.isArray(body.groups) ? body.groups : null;
      const duration = Number(body.duration || 60);
      const format = String(body.format || "9:16");
      const resolution = String(body.resolution || "1080x1920");

      if (!/^sb_[0-9]+_[0-9]+$/.test(jobId)) {
        throw new Error("ID pekerjaan storyboard tidak valid.");
      }
      if (!script && (!groups || !groups.length)) throw new Error("Narasi atau kelompok timestamp masih kosong.");
      if (!Number.isFinite(duration) || duration < 15 || duration > 600) {
        throw new Error("Durasi harus 15 sampai 600 detik.");
      }

      const cache = CacheService.getScriptCache();
      const cacheKey = STORYBOARD_CACHE_PREFIX + jobId;
      cache.put(cacheKey, JSON.stringify({ ok: true, status: "processing" }), 21600);

      try {
        const storyboard = groups && groups.length
          ? generateGroupedStoryboard_(groups, format, resolution)
          : generateStoryboard(script, duration, format, resolution);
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

    if (body.type === "imageResume") {
      const jobId = String(body.jobId || "");
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) throw new Error("ID pekerjaan gambar tidak valid.");
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(1000)) throw new Error("Pekerjaan gambar masih sedang berjalan. Tunggu sebentar lalu coba lanjutkan lagi.");
      try {
        const cache = CacheService.getScriptCache();
        const cacheKey = IMAGE_JOB_PREFIX + jobId;
        const cached = cache.get(cacheKey);
        if (!cached) throw new Error("Data pekerjaan gambar sudah kedaluwarsa. Gambar yang sudah tersimpan di R2 tetap aman, tetapi antrean lama tidak dapat dilanjutkan.");
        const job = JSON.parse(cached);
        if (job.status === "completed") throw new Error("Semua adegan pada pekerjaan ini sudah selesai.");
        if (!Array.isArray(job.scenes) || !job.scenes.length) throw new Error("Data adegan pada pekerjaan ini tidak lengkap.");
        job.status = "processing";
        delete job.error;
        delete job.failedScene;
        delete job.failedPromptDiagnostic;
        job.updatedAt = new Date().toISOString();
        cache.put(cacheKey, JSON.stringify(job), 21600);
      } finally {
        lock.releaseLock();
      }
      return ContentService.createTextOutput("IMAGE_JOB_RESUME_RECEIVED")
        .setMimeType(ContentService.MimeType.TEXT);
    }

    if (body.type === "imageStart") {
      const jobId = String(body.jobId || "");
      const storyboard = String(body.storyboard || "").trim();
      const format = String(body.format || "9:16");
      const sceneNumber = Number(body.sceneNumber || 0);
      const requestedSceneNumbers = Array.isArray(body.sceneNumbers)
        ? Array.from(new Set(body.sceneNumbers.map(Number).filter(value => Number.isInteger(value) && value > 0)))
        : [];
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) throw new Error("ID pekerjaan gambar tidak valid.");
      if (!storyboard) throw new Error("Storyboard masih kosong.");
      if (storyboard.length > 70000) throw new Error("Storyboard terlalu besar untuk antrean gambar (maksimal 70.000 karakter).");
      let scenes = parseStoryboardScenes_(storyboard);
      if (!scenes.length) throw new Error("Tidak ditemukan unit gambar berformat ADEGAN pada storyboard.");
      if (sceneNumber > 0) {
        scenes = scenes.filter(scene => Number(scene.scene) === sceneNumber);
        if (!scenes.length) throw new Error("Storyboard untuk adegan " + sceneNumber + " tidak ditemukan.");
      } else if (requestedSceneNumbers.length) {
        scenes = scenes.filter(scene => requestedSceneNumbers.includes(Number(scene.scene)));
        if (scenes.length !== requestedSceneNumbers.length) throw new Error("Sebagian adegan yang diminta tidak ditemukan di storyboard.");
        if (!scenes.length) throw new Error("Tidak ada adegan yang perlu dilanjutkan.");
      }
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
      const cache = CacheService.getScriptCache();
      const cacheKey = IMAGE_JOB_PREFIX + jobId;
      const serializedJob = JSON.stringify(job);
      if (serializedJob.length > 95000) throw new Error("Data antrean gambar terlalu besar untuk penyimpanan sementara.");
      cache.put(cacheKey, serializedJob, 21600);
      // Hanya pekerjaan gambar baru penuh yang membersihkan galeri R2.
      // Resume parsial dan regenerasi satu adegan wajib mempertahankan gambar yang sudah ada.
      if (sceneNumber <= 0 && requestedSceneNumbers.length === 0) {
        try {
          clearR2Prefix_("whatif-scenes/");
        } catch (cleanupError) {
          job.status = "failed";
          job.error = "Tidak dapat membersihkan gambar lama di R2: " + (cleanupError.message || cleanupError);
          cache.put(cacheKey, JSON.stringify(job), 21600);
        }
      }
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

  const requestOptions = {
    method: "post",
    contentType: "application/json",
    headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 9000 }
    }),
    muteHttpExceptions: true
  };

  // Ulangi otomatis hanya untuk gangguan sementara dari Gemini.
  let response;
  let data;
  for (let attempt = 1; attempt <= 3; attempt++) {
    response = UrlFetchApp.fetch(url, requestOptions);
    const responseText = response.getContentText();
    try {
      data = JSON.parse(responseText);
    } catch (parseError) {
      data = {};
    }

    const statusCode = response.getResponseCode();
    if (statusCode === 200) break;

    const errorMessage = data.error && data.error.message
      ? data.error.message
      : "Permintaan Gemini gagal (HTTP " + statusCode + ").";
    const temporaryFailure = [429, 500, 502, 503, 504].indexOf(statusCode) !== -1 ||
      /high demand|overloaded|temporarily unavailable|try again later/i.test(errorMessage);

    if (!temporaryFailure || attempt === 3) {
      throw new Error(errorMessage);
    }

    Utilities.sleep(attempt === 1 ? 2000 : 4000);
  }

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

function generateCueGroups_(cues) {
  const apiKey = getScriptProperty_("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY belum tersimpan untuk pengelompokan timestamp.");
  const cueInput = cues.map(cue => ({ index: cue.index, start: Number(cue.start.toFixed(3)), end: Number(cue.end.toFixed(3)), text: cue.text }));
  const prompt = [
    "Kamu adalah editor video edukasi. Kelompokkan subtitle Whisper yang berurutan menjadi unit adegan visual.",
    "Gabungkan beberapa cue hanya jika semuanya menjelaskan satu gagasan atau objek visual yang sama.",
    "Buat kelompok baru saat fokus objek, contoh, fakta, proses, tahapan, perbandingan, atau akibat berubah.",
    "Jangan mengubah, menghapus, memindahkan, atau mengarang teks. Jangan mengubah timestamp.",
    "Setiap kelompok harus berisi indeks cue yang berurutan dan bersebelahan. Semua indeks harus dipakai tepat satu kali.",
    "Hindari kelompok terlalu panjang; biasanya 1 sampai 4 cue per adegan, tetapi utamakan kesatuan makna.",
    "Keluarkan HANYA JSON valid dengan bentuk {\"groups\":[[0,1],[2],[3,4]]}. Tidak boleh ada markdown atau penjelasan.",
    "CUE DATA: " + JSON.stringify(cueInput)
  ].join("\n");
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent";
  const response = UrlFetchApp.fetch(url, {
    method: "post", contentType: "application/json", headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 2500 } }),
    muteHttpExceptions: true
  });
  const data = JSON.parse(response.getContentText() || "{}");
  if (response.getResponseCode() !== 200) throw new Error(data.error && data.error.message ? data.error.message : "Gemini gagal mengelompokkan timestamp.");
  const output = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
    ? data.candidates[0].content.parts.map(part => part.text || "").join("").trim() : "";
  const cleaned = output.replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/, "").trim();
  const parsed = JSON.parse(cleaned);
  const rawGroups = Array.isArray(parsed) ? parsed : parsed.groups;
  if (!Array.isArray(rawGroups) || !rawGroups.length) throw new Error("Gemini tidak mengembalikan daftar kelompok yang valid.");
  let expected = 0;
  const groups = rawGroups.map((indices, index) => {
    if (!Array.isArray(indices) || !indices.length) throw new Error("Ada kelompok timestamp yang kosong.");
    const normalized = indices.map(Number);
    normalized.forEach(value => {
      if (!Number.isInteger(value) || value !== expected) throw new Error("Urutan kelompok tidak lengkap atau tidak berurutan.");
      expected++;
    });
    const first = cues[normalized[0]];
    const last = cues[normalized[normalized.length - 1]];
    return { scene: index + 1, cueIndices: normalized, start: first.start, end: last.end, text: normalized.map(value => cues[value].text).join(" ").replace(/\s+/g, " ").trim() };
  });
  if (expected !== cues.length) throw new Error("AI tidak memasukkan seluruh timestamp ke dalam kelompok.");
  return groups;
}

function generateGroupedStoryboard_(groups, format, resolution) {
  if (!Array.isArray(groups) || !groups.length || groups.length > 120) throw new Error("Kelompok adegan tidak valid.");
  const safeArea = getStoryboardSafeAreaGuidance_(format);
  const normalized = groups.map((group, index) => {
    const start = Number(group.start), end = Number(group.end), text = String(group.text || "").trim();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !text) throw new Error("Data kelompok adegan " + (index + 1) + " tidak lengkap.");
    return { scene: index + 1, start: start, end: end, duration: end - start, text: text };
  });
  const prompt = [
    "Buat storyboard video edukasi WHAT IF berdasarkan kelompok timestamp voice-over yang sudah ditetapkan.",
    "WAJIB menghasilkan tepat satu unit storyboard untuk setiap kelompok. Jangan menggabungkan, memecah, mengurutkan ulang, atau menghilangkan kelompok.",
    "Teks narasi tiap kelompok harus dipertahankan persis sebagai SEGMENT_VO. Jangan parafrasekan.",
    "Setiap gambar adalah Minimalist 3D Illustration bergaya edukasi, komposisi vertikal sesuai format, bentuk sederhana dan bersih, pencahayaan lembut, material dan warna objek jelas, latar tidak ramai. Sudut pandang orang ketiga; narator hanya berupa voice-over dan tidak tampil sebagai karakter. Gambar diam, tanpa gerakan kamera, bukan foto, bukan kolase, bukan panel.",
    "Narator hanya suara dan tidak muncul sebagai karakter. Jangan tambahkan fakta, objek, angka, atau akibat yang tidak didukung narasi.",
    "Buat instruksi visual konkret: subjek utama, objek yang terlihat, tindakan/kondisi, posisi, hubungan antarobjek, dan detail penting.",
    "Gunakan satu ilustrasi yang paling menjelaskan kelompok narasi. Tidak perlu gerakan kamera.",
    "Format " + format + ", resolusi " + resolution + ". " + safeArea,
    "Keluarkan HANYA JSON valid berupa array: [{\"scene\":1,\"visual\":\"deskripsi visual rinci\"}].",
    "KELOMPOK TIMESTAMP: " + JSON.stringify(normalized)
  ].join("\n\n");
  const apiKey = getScriptProperty_("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY belum tersimpan untuk storyboard.");
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent";
  const response = UrlFetchApp.fetch(url, {
    method: "post", contentType: "application/json", headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.45, maxOutputTokens: 7000 } }),
    muteHttpExceptions: true
  });
  const data = JSON.parse(response.getContentText() || "{}");
  if (response.getResponseCode() !== 200) throw new Error(data.error && data.error.message ? data.error.message : "Gemini gagal membuat storyboard.");
  const output = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
    ? data.candidates[0].content.parts.map(part => part.text || "").join("").trim() : "";
  const parsed = JSON.parse(output.replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/, "").trim());
  const visuals = Array.isArray(parsed) ? parsed : parsed.scenes;
  if (!Array.isArray(visuals) || visuals.length !== normalized.length) throw new Error("Jumlah storyboard tidak sama dengan jumlah kelompok timestamp.");
  return normalized.map((group, index) => {
    const item = visuals[index] || {}, visual = String(item.visual || item.description || "").trim();
    if (!visual) throw new Error("Deskripsi visual adegan " + (index + 1) + " kosong.");
    return [
      "GAMBAR " + group.scene + " | DURASI: " + group.duration.toFixed(3),
      "TIPE_VISUAL: STILL",
      "SEGMENT_VO: " + group.text,
      "RENTANG_TIMESTAMP: " + group.start.toFixed(3) + " - " + group.end.toFixed(3),
      "VISUAL: " + visual
    ].join("\n");
  }).join("\n\n");
}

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
    // Optimalkan makna storyboard menjadi prompt visual Bahasa Inggris sebelum dikirim ke FLUX.
    const prompt = optimizeFluxPrompt_(scene, job.format);
    // Simpan prompt final yang benar-benar dikirim ke FLUX untuk diagnostik.
    job.lastPromptDiagnostic = {
      scene: scene.scene,
      prompt: String(prompt || "").slice(0, 3500),
      generatedAt: new Date().toISOString()
    };
    cache.put(cacheKey, JSON.stringify(job), 21600);
    const imageBase64 = generateFluxImage_(prompt, scene.scene);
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

function optimizeFluxPrompt_(scene, format) {
  const apiKey = getScriptProperty_("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY belum tersimpan untuk optimasi prompt gambar.");

  const ratio = String(format || "9:16");
  const layout = ratio === "16:9"
    ? "Landscape 16:9 composition. Keep all important subjects near the center; leave the bottom 15% visually quiet for subtitles."
    : ratio === "1:1"
      ? "Square 1:1 composition. Keep important subjects within the central 80%; leave the bottom 15% visually quiet."
      : "Portrait 9:16 composition. Keep all important subjects in the central vertical area; leave the bottom 18% visually quiet for subtitles.";

  const storyboard = String(scene && scene.storyboard || "")
    .replace(/^\s*SEGMENT_VO\s*:[^\n]*(?:\n|$)/gim, "")
    .replace(/^\s*NARASI\s*:[^\n]*(?:\n|$)/gim, "")
    .trim();
  if (!storyboard) throw new Error("Storyboard adegan " + scene.scene + " kosong.");

  const instruction = [
    "Convert the Indonesian visual storyboard below into ONE concise, precise English text-to-image prompt for FLUX.1 Schnell.",
    "STRICT MEANING PRESERVATION:",
    "- Understand the full scene and preserve its exact visual meaning.",
    "- Preserve specified subjects, object counts, object types, appearance, condition, actions, positions, spatial relationships, quantities, numbers, and cause-and-effect.",
    "- VISUAL is the primary description of what must appear. Use LATAR only for setting and atmosphere. Use AREA_AMAN only for composition.",
    "- Include supporting text only when TEKS_PENDUKUNG explicitly requests readable text. If it says 'tidak ada', 'none', or equivalent, do not include text in the image.",
    "- Do not invent, replace, omit, embellish, or reinterpret scene content. Never turn one scene into a comic, storyboard page, collage, grid, or multiple panels.",
    "- Do not include narration, voice-over, scene labels, field names, explanations, or meta-instructions in the final prompt.",
    "- If a detail is ambiguous, choose the most literal interpretation supported by the storyboard; do not add assumptions.",
    "- Write natural, direct English visual description. Keep it concise and under 1300 characters.",
    "FIXED ART DIRECTION — preserve this style in every image:",
    "A refined 2D editorial educational illustration for a vintage illustrated knowledge book. Clean confident ink outlines, accurate natural proportions, carefully controlled rich colors, subtle 2D shading, warm gentle lighting, and a softly textured aged yellowish-cream paper background. Clearly illustrated, not photorealistic, not 3D.",
    "COMPOSITION:",
    layout,
    "Create one complete, static illustration. Keep the main subject clearly centered and visually dominant. No decorative lettering, random text, logos, or watermarks.",
    "INDONESIAN STORYBOARD:",
    storyboard,
    "Return ONLY the final English image prompt. No quotation marks or explanation."
  ].join("\n");

  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent";
  let response;
  try {
    response = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: { "x-goog-api-key": apiKey },
      payload: JSON.stringify({
        contents: [{ parts: [{ text: instruction }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 450 }
      }),
      muteHttpExceptions: true
    });
  } catch (error) {
    throw new Error("Gagal mengoptimalkan prompt adegan " + scene.scene + ": " + (error.message || "koneksi Gemini bermasalah"));
  }

  let result = {};
  try { result = JSON.parse(response.getContentText()); } catch (error) {}
  if (response.getResponseCode() !== 200) {
    const message = result.error && result.error.message ? result.error.message : "Gemini gagal mengoptimalkan prompt.";
    throw new Error("Optimasi prompt adegan " + scene.scene + " gagal: " + message);
  }
  const output = result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts
    ? result.candidates[0].content.parts.map(function(part) { return part.text || ""; }).join("").trim()
    : "";
  if (!output) throw new Error("Gemini menghasilkan prompt kosong untuk adegan " + scene.scene + ".");
  if (output.length > 1900) throw new Error("Prompt hasil optimasi adegan " + scene.scene + " terlalu panjang (" + output.length + " karakter).");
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
    throw new Error("Prompt adegan " + sceneNumber + " masih " + promptText.length + " karakter (batas FLUX 2.048). Ringkas deskripsi storyboard; instruksi visual otomatis sudah dipadatkan.");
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


// Hapus hanya objek di prefix media milik WHAT IF. Prefix lain dalam bucket tidak disentuh.
function clearR2Prefix_(prefix) {
  const safePrefix = String(prefix || "");
  if (safePrefix !== "whatif-scenes/" && safePrefix !== "whatif-audio/") {
    throw new Error("Prefix pembersihan R2 tidak diizinkan.");
  }
  const accountId = getScriptProperty_("CLOUDFLARE_ACCOUNT_ID");
  const accessKey = getScriptProperty_("R2_ACCESS_KEY_ID");
  const secretKey = getScriptProperty_("R2_SECRET_ACCESS_KEY");
  const bucket = getScriptProperty_("R2_BUCKET_NAME");
  const region = getScriptProperty_("R2_REGION") || "auto";
  const host = accountId + ".r2.cloudflarestorage.com";
  let continuationToken = "";
  let deleted = 0;

  do {
    const queryParts = [];
    if (continuationToken) queryParts.push("continuation-token=" + awsEncode_(continuationToken));
    queryParts.push("list-type=2");
    queryParts.push("prefix=" + awsEncode_(safePrefix));
    const query = queryParts.join("&");
    const canonicalUri = "/" + awsEncode_(bucket);
    const emptyHash = sha256Hex_([]);
    const now = new Date();
    const amzDate = Utilities.formatDate(now, "UTC", "yyyyMMdd'T'HHmmss'Z'");
    const dateStamp = Utilities.formatDate(now, "UTC", "yyyyMMdd");
    const canonicalHeaders = "host:" + host + "\n" +
      "x-amz-content-sha256:" + emptyHash + "\n" +
      "x-amz-date:" + amzDate + "\n";
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
    const canonicalRequest = "GET\n" + canonicalUri + "\n" + query + "\n" +
      canonicalHeaders + "\n" + signedHeaders + "\n" + emptyHash;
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
    const listResponse = UrlFetchApp.fetch("https://" + host + canonicalUri + "?" + query, {
      method: "get",
      headers: { Authorization: authorization, "x-amz-date": amzDate, "x-amz-content-sha256": emptyHash },
      muteHttpExceptions: true
    });
    if (listResponse.getResponseCode() !== 200) {
      throw new Error("Gagal membaca daftar R2 (HTTP " + listResponse.getResponseCode() + "): " + listResponse.getContentText().slice(0, 300));
    }
    const xml = XmlService.parse(listResponse.getContentText());
    const root = xml.getRootElement();
    const namespace = root.getNamespace();
    const contents = root.getChildren("Contents", namespace);
    contents.forEach(function(item) {
      const keyElement = item.getChild("Key", namespace);
      const objectKey = keyElement ? keyElement.getText() : "";
      if (!objectKey || objectKey.indexOf(safePrefix) !== 0) return;
      deleteR2Object_(objectKey, accountId, accessKey, secretKey, bucket, region, host);
      deleted++;
    });
    const truncated = root.getChildText("IsTruncated", namespace) === "true";
    const nextToken = root.getChildText("NextContinuationToken", namespace) || "";
    continuationToken = truncated ? nextToken : "";
    if (truncated && !continuationToken) throw new Error("R2 menandai daftar belum selesai tetapi token halaman berikutnya kosong.");
  } while (continuationToken);

  return deleted;
}

function deleteR2Object_(objectKey, accountId, accessKey, secretKey, bucket, region, host) {
  const canonicalUri = "/" + awsEncode_(bucket) + "/" +
    String(objectKey).split("/").map(awsEncode_).join("/");
  const emptyHash = sha256Hex_([]);
  const now = new Date();
  const amzDate = Utilities.formatDate(now, "UTC", "yyyyMMdd'T'HHmmss'Z'");
  const dateStamp = Utilities.formatDate(now, "UTC", "yyyyMMdd");
  const canonicalHeaders = "host:" + host + "\n" +
    "x-amz-content-sha256:" + emptyHash + "\n" +
    "x-amz-date:" + amzDate + "\n";
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = "DELETE\n" + canonicalUri + "\n\n" +
    canonicalHeaders + "\n" + signedHeaders + "\n" + emptyHash;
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
  const response = UrlFetchApp.fetch("https://" + host + canonicalUri, {
    method: "delete",
    headers: { Authorization: authorization, "x-amz-date": amzDate, "x-amz-content-sha256": emptyHash },
    muteHttpExceptions: true
  });
  const status = response.getResponseCode();
  if (status < 200 || status >= 300) {
    throw new Error("Gagal menghapus objek " + objectKey + " (HTTP " + status + "): " + response.getContentText().slice(0, 250));
  }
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

// --- Single active WHAT IF project persistence (Google Sheets) ---
const ACTIVE_PROJECT_PROPERTY = "WHATIF_ACTIVE_PROJECT_SHEET_ID";
const ACTIVE_PROJECT_SHEET_NAME = "WHAT IF - Progres Aktif";

function getActiveProjectSheet_() {
  const properties = PropertiesService.getScriptProperties();
  let spreadsheetId = properties.getProperty(ACTIVE_PROJECT_PROPERTY);
  let spreadsheet;
  if (spreadsheetId) {
    try {
      spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    } catch (error) {
      throw new Error("Spreadsheet progres WHAT IF tidak dapat dibuka: " + error.message);
    }
  } else {
    spreadsheet = SpreadsheetApp.create(ACTIVE_PROJECT_SHEET_NAME);
    spreadsheetId = spreadsheet.getId();
    properties.setProperty(ACTIVE_PROJECT_PROPERTY, spreadsheetId);
    const sheet = spreadsheet.getSheets()[0];
    sheet.setName("Progres");
    sheet.getRange(1, 1, 1, 3).setValues([["Kunci", "Data", "Diperbarui"]]);
    sheet.setFrozenRows(1);
    sheet.getRange("A1:C1").setFontWeight("bold");
  }
  return spreadsheet.getSheetByName("Progres") || spreadsheet.insertSheet("Progres");
}

function saveActiveProject_(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Data progres tidak valid.");
  const keys = Object.keys(data);
  if (keys.length > 250) throw new Error("Terlalu banyak bagian data progres.");
  const updatedAt = new Date().toISOString();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error("Penyimpanan progres sedang sibuk. Coba sebentar lagi.");
  try {
    const sheet = getActiveProjectSheet_();
    // Merge incoming keys into the existing project snapshot. A partial or stale
    // browser save must not erase project fields that were not included in its payload.
    const merged = {};
    if (sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues().forEach(function(row) {
        const existingKey = String(row[0] || "");
        if (/^whatif_[a-zA-Z0-9_-]{1,100}$/.test(existingKey)) {
          merged[existingKey] = String(row[1] == null ? "" : row[1]);
        }
      });
    }
    keys.forEach(function(key) {
      if (!/^whatif_[a-zA-Z0-9_-]{1,100}$/.test(key)) return;
      const value = String(data[key] == null ? "" : data[key]);
      if (value.length > 45000) throw new Error("Data " + key + " terlalu besar untuk satu sel spreadsheet.");
      // A blank/stale browser snapshot must not erase the active idea or narration.
      // These two fields are replaced only when a non-empty value is submitted.
      if ((key === "whatif_idea" || key === "whatif_script") && value.trim() === "" &&
          String(merged[key] || "").trim() !== "") return;
      merged[key] = value;
    });
    const rows = [["Kunci", "Data", "Diperbarui"]];
    Object.keys(merged).sort().forEach(function(key) {
      rows.push([key, merged[key], updatedAt]);
    });
    sheet.clearContents();
    sheet.getRange(1, 1, rows.length, 3).setValues(rows);
    sheet.setFrozenRows(1);
    return { ok: true, savedAt: updatedAt, keysSaved: rows.length - 1 };
  } finally {
    lock.releaseLock();
  }
}

function loadActiveProject_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty(ACTIVE_PROJECT_PROPERTY);
  if (!spreadsheetId) return { ok: true, exists: false, data: {} };
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  const sheet = spreadsheet.getSheetByName("Progres");
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, exists: false, data: {} };
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  const data = {};
  values.forEach(function(row) {
    const key = String(row[0] || "");
    if (/^whatif_[a-zA-Z0-9_-]{1,100}$/.test(key)) data[key] = String(row[1] == null ? "" : row[1]);
  });
  return { ok: true, exists: Object.keys(data).length > 0, data: data };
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
            " Ucapkan semua kata dengan jelas dan alami. Beri jeda singkat yang alami sekitar setengah detik setiap berpindah paragraf, tanpa memutus frasa dalam satu paragraf. Jangan menambahkan kalimat, pembuka, penutup, atau komentar di luar naskah."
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
  let audioMimeType = "";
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
        audioMimeType = String(inlineData.mimeType || inlineData.mime_type || "audio/pcm");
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

  const generatedAudioBytes = Utilities.base64Decode(audioBase64);
  if (!generatedAudioBytes || !generatedAudioBytes.length) throw new Error("Data audio dari Gemini kosong.");

  // Tambahkan keheningan sungguhan pada file WAV: 0,8 detik di awal dan 0,5 detik di akhir.
  // Instruksi TTS di atas juga meminta jeda alami di antara paragraf.
  const audioBytes = addVoiceoverPauses_(generatedAudioBytes, audioMimeType);

  // Catat perpindahan tahap berdasarkan respons nyata Gemini dan proses upload.
  CacheService.getScriptCache().put(VOICEOVER_CACHE_PREFIX + jobId, JSON.stringify({
    ok: true, status: "processing", jobId: jobId,
    stage: "upload_r2", message: "Gemini mengirim audio. Mengunggah file WAV ke R2."
  }), 21600);

  // Satu file voice-over aktif; PUT ke object key yang sama menggantikan audio sebelumnya.
  const objectKey = "whatif-audio/voiceover.wav";
  uploadBytesToR2_(audioBytes, objectKey, "audio/wav");
  const publicBase = getScriptProperty_("R2_PUBLIC_BASE_URL").replace(/\/+$/, "");
  const encodedKey = objectKey.split("/").map(function (part) {
    return encodeURIComponent(part);
  }).join("/");
  const publicUrl = publicBase + "/" + encodedKey + "?v=" + encodeURIComponent(jobId);
  CacheService.getScriptCache().put(VOICEOVER_CACHE_PREFIX + jobId, JSON.stringify({
    ok: true, status: "processing", jobId: jobId,
    stage: "r2_uploaded", message: "Upload R2 mendapat respons sukses."
  }), 21600);
  return publicUrl;
}


function addVoiceoverPauses_(sourceBytes, mimeType) {
  const bytes = sourceBytes.map(function (value) { return value & 255; });
  const isWav = bytes.length >= 12 &&
    String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === "RIFF" &&
    String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WAVE";

  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataStart = 0;
  let dataLength = bytes.length;
  let dataSizeOffset = -1;
  let header = [];

  if (isWav) {
    let offset = 12;
    let formatFound = false;
    while (offset + 8 <= bytes.length) {
      const chunkId = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
      const chunkSize = (bytes[offset + 4] | (bytes[offset + 5] << 8) |
        (bytes[offset + 6] << 16) | (bytes[offset + 7] << 24)) >>> 0;
      const chunkData = offset + 8;
      if (chunkData + chunkSize > bytes.length) throw new Error("Struktur WAV dari Gemini tidak lengkap.");
      if (chunkId === "fmt " && chunkSize >= 16) {
        const audioFormat = bytes[chunkData] | (bytes[chunkData + 1] << 8);
        channels = bytes[chunkData + 2] | (bytes[chunkData + 3] << 8);
        sampleRate = (bytes[chunkData + 4] | (bytes[chunkData + 5] << 8) |
          (bytes[chunkData + 6] << 16) | (bytes[chunkData + 7] << 24)) >>> 0;
        bitsPerSample = bytes[chunkData + 14] | (bytes[chunkData + 15] << 8);
        if (audioFormat !== 1) throw new Error("Format WAV Gemini bukan PCM standar; jeda audio tidak dapat ditambahkan dengan aman.");
        formatFound = true;
      }
      if (chunkId === "data") {
        dataStart = chunkData;
        dataLength = chunkSize;
        dataSizeOffset = offset + 4;
        break;
      }
      offset = chunkData + chunkSize + (chunkSize % 2);
    }
    if (!formatFound || dataSizeOffset < 0) throw new Error("Header WAV Gemini tidak memiliki bagian PCM yang dikenali.");
    header = bytes.slice(0, dataStart);
  } else {
    const rateMatch = String(mimeType || "").match(/rate=(\d+)/i);
    if (rateMatch) sampleRate = Number(rateMatch[1]);
    // Gemini PCM TTS menggunakan audio PCM 16-bit; bila tidak ada metadata, gunakan 24 kHz mono.
    if (!/^audio\/(pcm|l16)/i.test(String(mimeType || "audio/pcm"))) {
      throw new Error("Format audio Gemini tidak dikenali: " + mimeType);
    }
    header = [
      82,73,70,70, 0,0,0,0, 87,65,86,69,
      102,109,116,32, 16,0,0,0, 1,0, channels,0,
      sampleRate & 255,(sampleRate >>> 8)&255,(sampleRate >>> 16)&255,(sampleRate >>> 24)&255,
      (sampleRate*channels*bitsPerSample/8)&255,
      ((sampleRate*channels*bitsPerSample/8)>>>8)&255,
      ((sampleRate*channels*bitsPerSample/8)>>>16)&255,
      ((sampleRate*channels*bitsPerSample/8)>>>24)&255,
      (channels*bitsPerSample/8)&255,0,bitsPerSample,0,
      100,97,116,97, 0,0,0,0
    ];
    dataSizeOffset = 40;
  }

  if (bitsPerSample !== 16 || !sampleRate || !channels) {
    throw new Error("Format audio tidak didukung untuk penambahan jeda (diperlukan PCM 16-bit).");
  }
  const frameBytes = channels * bitsPerSample / 8;
  const leadingLength = Math.round(sampleRate * 0.8) * frameBytes;
  const trailingLength = Math.round(sampleRate * 0.5) * frameBytes;
  const leading = new Array(leadingLength).fill(0);
  const trailing = new Array(trailingLength).fill(0);
  const audioData = bytes.slice(dataStart, dataStart + dataLength);
  const result = header.concat(leading, audioData, trailing, bytes.slice(dataStart + dataLength));
  const newDataLength = dataLength + leadingLength + trailingLength;
  const writeUint32 = function (array, index, value) {
    array[index] = value & 255;
    array[index + 1] = (value >>> 8) & 255;
    array[index + 2] = (value >>> 16) & 255;
    array[index + 3] = (value >>> 24) & 255;
  };
  writeUint32(result, dataSizeOffset, newDataLength);
  writeUint32(result, 4, result.length - 8);
  return result.map(function (value) { return value > 127 ? value - 256 : value; });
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
  // Apps Script HMAC overload expects matching byte-array inputs when the key is bytes.
  const valueBytes = Array.isArray(value) ? value : Utilities.newBlob(String(value)).getBytes();
  const keyBytes = Array.isArray(key) ? key : Utilities.newBlob(String(key)).getBytes();
  return Utilities.computeHmacSha256Signature(valueBytes, keyBytes);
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


// --- Free FFmpeg per-scene motion renderer via GitHub Actions ---
function startSceneMotion_(request) {
  const jobId = String(request.jobId || "");
  const sceneNumber = Number(request.sceneNumber);
  const duration = Number(request.duration);
  const width = Number(request.width);
  const height = Number(request.height);
  const motion = String(request.motion || "zoom_in");
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) throw new Error("ID animasi tidak valid.");
  if (!Number.isInteger(sceneNumber) || sceneNumber < 1 || sceneNumber > 300) throw new Error("Nomor adegan tidak valid.");
  if (!Number.isFinite(duration) || duration < 1 || duration > 12) throw new Error("Durasi preview harus 1–12 detik.");
  const allowedSizes = ["720x1280", "1280x720", "900x900"];
  if (allowedSizes.indexOf(width + "x" + height) < 0) throw new Error("Resolusi preview tidak diizinkan.");
  const allowedMotion = ["zoom_in", "zoom_out", "pan_left", "pan_right", "drift"];
  if (allowedMotion.indexOf(motion) < 0) throw new Error("Jenis gerakan kamera tidak diizinkan.");
  const publicBase = getScriptProperty_("R2_PUBLIC_BASE_URL").replace(/\/$/, "");
  if (!request.imageUrl || request.imageUrl.indexOf(publicBase + "/whatif-scenes/") !== 0 || request.imageUrl.length > 2048) {
    throw new Error("Gambar sumber harus berasal dari folder whatif-scenes di R2 WHAT IF.");
  }
  const cache = CacheService.getScriptCache();
  const key = "whatif_motion_" + jobId;
  const existing = cache.get(key);
  if (existing) {
    const saved = JSON.parse(existing);
    if (saved.status === "queued" || saved.status === "in_progress" || saved.status === "completed") return saved;
  }
  const objectKey = "whatif-motion/scene-" + String(sceneNumber).padStart(2, "0") + "-" + jobId + ".mp4";
  const uploadUrl = createR2PresignedPutUrl_(objectKey, 900);
  const job = {
    ok: true, status: "queued", jobId: jobId, sceneNumber: sceneNumber,
    objectKey: objectKey, startedAt: new Date().toISOString()
  };
  cache.put(key, JSON.stringify(job), 21600);
  try {
    githubApiRequest_("/repos/enamsisi/whatif-video-maker/actions/workflows/ffmpeg-motion.yml/dispatches", {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({
        ref: "main",
        inputs: {
          job_id: jobId, scene_number: String(sceneNumber), image_url: request.imageUrl,
          duration: String(duration), width: String(width), height: String(height),
          motion: motion, upload_url: uploadUrl
        }
      })
    });
  } catch (error) {
    const failed = { ok: false, status: "failed", jobId: jobId, error: error.message || "GitHub Actions gagal menerima pekerjaan FFmpeg." };
    cache.put(key, JSON.stringify(failed), 21600);
    throw error;
  }
  return job;
}

function createR2PresignedPutUrl_(objectKey, expiresSeconds) {
  const accountId = getScriptProperty_("CLOUDFLARE_ACCOUNT_ID");
  const accessKey = getScriptProperty_("R2_ACCESS_KEY_ID");
  const secretKey = getScriptProperty_("R2_SECRET_ACCESS_KEY");
  const bucket = getScriptProperty_("R2_BUCKET_NAME");
  const region = getScriptProperty_("R2_REGION") || "auto";
  if (!accountId || !accessKey || !secretKey || !bucket) throw new Error("Konfigurasi R2 belum lengkap di Script Properties.");
  const host = accountId + ".r2.cloudflarestorage.com";
  const canonicalUri = "/" + awsEncode_(bucket) + "/" + String(objectKey).split("/").map(awsEncode_).join("/");
  const now = new Date();
  const amzDate = Utilities.formatDate(now, "UTC", "yyyyMMdd'T'HHmmss'Z'");
  const dateStamp = Utilities.formatDate(now, "UTC", "yyyyMMdd");
  const scope = dateStamp + "/" + region + "/s3/aws4_request";
  const credential = accessKey + "/" + scope;
  const query = [
    "X-Amz-Algorithm=AWS4-HMAC-SHA256",
    "X-Amz-Credential=" + awsEncode_(credential),
    "X-Amz-Date=" + amzDate,
    "X-Amz-Expires=" + String(Math.max(60, Math.min(3600, Number(expiresSeconds) || 900))),
    "X-Amz-SignedHeaders=host"
  ].join("&");
  const canonicalRequest = "PUT\n" + canonicalUri + "\n" + query + "\nhost:" + host + "\n\nhost\nUNSIGNED-PAYLOAD";
  const stringToSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" +
    sha256Hex_(Utilities.newBlob(canonicalRequest).getBytes());
  const kDate = hmacSha256_(dateStamp, Utilities.newBlob("AWS4" + secretKey).getBytes());
  const kRegion = hmacSha256_(region, kDate);
  const kService = hmacSha256_("s3", kRegion);
  const kSigning = hmacSha256_("aws4_request", kService);
  const signature = bytesToHex_(hmacSha256_(stringToSign, kSigning));
  return "https://" + host + canonicalUri + "?" + query + "&X-Amz-Signature=" + signature;
}

function getSceneMotionStatus_(jobId) {
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(jobId)) throw new Error("ID animasi tidak valid.");
  const cache = CacheService.getScriptCache();
  const key = "whatif_motion_" + jobId;
  const cached = cache.get(key);
  if (!cached) return { ok: false, status: "failed", error: "Pekerjaan animasi tidak ditemukan atau kedaluwarsa." };
  const job = JSON.parse(cached);
  if (job.status === "failed") return job;
  const response = githubApiRequest_("/repos/enamsisi/whatif-video-maker/actions/workflows/ffmpeg-motion.yml/runs?event=workflow_dispatch&per_page=30");
  const runs = JSON.parse(response.getContentText()).workflow_runs || [];
  const run = runs.find(item => String(item.display_title || item.name || "").indexOf("WHATIF-MOTION-" + jobId) >= 0);
  if (!run) return { ok: true, status: "queued", jobId: jobId, message: "Menunggu GitHub Actions memulai FFmpeg." };
  if (run.status !== "completed") return { ok: true, status: run.status === "queued" ? "queued" : "in_progress", jobId: jobId, runUrl: run.html_url || "", message: "FFmpeg sedang membuat preview adegan " + job.sceneNumber + "." };
  if (run.conclusion !== "success") {
    const failed = { ok: false, status: "failed", jobId: jobId, error: "FFmpeg berakhir dengan status " + String(run.conclusion || "unknown") + ". Periksa log GitHub Actions." };
    cache.put(key, JSON.stringify(failed), 21600);
    return failed;
  }
  const clipUrl = getScriptProperty_("R2_PUBLIC_BASE_URL").replace(/\/$/, "") + "/" + job.objectKey + "?v=" + encodeURIComponent(jobId);
  const completed = { ok: true, status: "completed", jobId: jobId, sceneNumber: job.sceneNumber, clip_url: clipUrl, runUrl: run.html_url || "" };
  cache.put(key, JSON.stringify(completed), 21600);
  return completed;
}

// --- GitHub Actions Whisper transcription bridge ---
function githubApiRequest_(path, options) {
  const token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) throw new Error("Token GitHub belum disimpan. Tambahkan GITHUB_TOKEN di Script Properties Apps Script.");
  const response = UrlFetchApp.fetch("https://api.github.com" + path, Object.assign({
    method: "get",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    },
    muteHttpExceptions: true
  }, options || {}));
  const code = response.getResponseCode();
  const body = response.getContentText();
  if (code < 200 || code >= 300) {
    let detail = body;
    try { const parsed = JSON.parse(body); detail = parsed.message || body; } catch (_) {}
    throw new Error("GitHub API (" + code + "): " + String(detail).slice(0, 300));
  }
  return response;
}

function validateTranscriptionAudioUrl_(audioUrl, jobId) {
  if (!audioUrl || audioUrl.length > 2048) throw new Error("URL voice-over tidak valid.");
  const match = audioUrl.match(/^https:\/\/([a-z0-9-]+\.r2\.dev)(\/whatif-audio\/(?:voiceover|[A-Za-z0-9_-]{8,100})\.wav)(?:\?([^#]*))?$/i);
  if (!match) throw new Error("URL harus berupa file voice-over WHAT IF dari Cloudflare R2.");
  const versionMatch = String(match[3] || "").match(/(?:^|&)v=([^&]+)/);
  const version = versionMatch ? decodeURIComponent(versionMatch[1]) : "";
  if (version && version !== jobId) throw new Error("ID pekerjaan tidak cocok dengan file voice-over.");
}

function startTranscriptionWorkflow_(jobId, audioUrl) {
  const cache = CacheService.getScriptCache();
  const jobKey = TRANSCRIPTION_CACHE_PREFIX + jobId;
  const existing = cache.get(jobKey);
  if (existing) {
    const saved = JSON.parse(existing);
    if (saved.status === "completed") return;
    if (saved.status === "queued" || saved.status === "in_progress") {
      const age = Date.now() - Date.parse(saved.startedAt || "");
      if (Number.isFinite(age) && age < 5 * 60 * 1000) return;
      // Hindari status antrean palsu yang menggantung bila dispatch sebelumnya tidak pernah membuat run.
      const checkResponse = githubApiRequest_("/repos/enamsisi/whatif-video-maker/actions/workflows/transcribe-voiceover.yml/runs?event=workflow_dispatch&per_page=30");
      const checkRuns = JSON.parse(checkResponse.getContentText()).workflow_runs || [];
      const existingRun = checkRuns.find(item =>
        String(item.display_title || "") === "Transcribe VO " + jobId
      );
      if (existingRun && (existingRun.status !== "completed" || existingRun.conclusion === "success")) return;
      cache.remove(jobKey);
    }
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error("Antrean transkripsi sedang sibuk. Coba lagi sebentar.");
  try {
    const countKey = "whatif_transcription_dispatch_hour";
    const count = Number(cache.get(countKey) || 0);
    if (count >= 5) throw new Error("Batas keamanan tercapai: maksimal 5 transkripsi per jam. Coba lagi nanti.");
    cache.put(countKey, String(count + 1), 3600);
    cache.put(jobKey, JSON.stringify({ ok: true, status: "queued", jobId: jobId, startedAt: new Date().toISOString() }), 21600);
    const payload = {
      ref: "main",
      inputs: { audio_url: audioUrl, job_id: jobId }
    };
    try {
      githubApiRequest_("/repos/enamsisi/whatif-video-maker/actions/workflows/transcribe-voiceover.yml/dispatches", {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify(payload)
      });
    } catch (error) {
      cache.put(jobKey, JSON.stringify({ ok: false, status: "failed", jobId: jobId, error: error.message || "GitHub gagal menerima pekerjaan transkripsi." }), 21600);
      cache.put(countKey, String(Math.max(0, count)), 3600);
      throw error;
    }
  } finally {
    lock.releaseLock();
  }
}

function getTranscriptionStatus_(jobId) {
  const cache = CacheService.getScriptCache();
  const resultKey = TRANSCRIPTION_RESULT_PREFIX + jobId;
  const cachedResult = cache.get(resultKey);
  if (cachedResult) return JSON.parse(cachedResult);
  const jobKey = TRANSCRIPTION_CACHE_PREFIX + jobId;
  const cachedJob = cache.get(jobKey);
  if (!cachedJob) {
    if (!PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN")) {
      return { ok: false, status: "needs_token", error: "Token GitHub belum disimpan di Script Properties Apps Script." };
    }
    return { ok: false, status: "not_found", error: "Pekerjaan transkripsi belum ditemukan. Jalankan transkripsi dari aplikasi." };
  }
  const job = JSON.parse(cachedJob);
  if (job.status === "failed") return job;
  if (job.status === "completed" && job.runId) return job;
  const runsResponse = githubApiRequest_("/repos/enamsisi/whatif-video-maker/actions/workflows/transcribe-voiceover.yml/runs?event=workflow_dispatch&per_page=30");
  const runs = (JSON.parse(runsResponse.getContentText()).workflow_runs || []);
  const run = runs.find(item => String(item.display_title || "") === "Transcribe VO " + jobId);
  if (!run) {
    const started = Date.parse(job.startedAt || "");
    if (started && Date.now() - started > 15 * 60 * 1000) {
      return { ok: false, status: "failed", error: "GitHub tidak menemukan proses transkripsi setelah 15 menit. Coba jalankan ulang." };
    }
    return { ok: true, status: "queued", jobId: jobId, message: "Menunggu GitHub Actions memulai Whisper..." };
  }
  if (run.status !== "completed") {
    return { ok: true, status: run.status === "queued" ? "queued" : "in_progress", jobId: jobId, runId: run.id, runUrl: run.html_url || "", message: "Whisper sedang memproses voice-over di GitHub Actions (Run #" + run.id + ")." };
  }
  if (run.conclusion !== "success") {
    return { ok: false, status: "failed", jobId: jobId, error: "Proses Whisper berakhir dengan status " + String(run.conclusion || "unknown") + ". Buka riwayat GitHub Actions untuk detail." };
  }
  const artifactsResponse = githubApiRequest_("/repos/enamsisi/whatif-video-maker/actions/runs/" + run.id + "/artifacts");
  const artifacts = (JSON.parse(artifactsResponse.getContentText()).artifacts || []);
  const artifact = artifacts.find(item => item.name === "whatif-subtitles-" + run.id && !item.expired);
  if (!artifact) throw new Error("Proses Whisper selesai, tetapi file hasil transcription.json tidak ditemukan.");
  // GitHub redirects artifact downloads to Azure Blob Storage.
  // Keep the GitHub token on the API request only; Azure uses its own signed URL.
  const artifactApiUrl = "https://api.github.com/repos/enamsisi/whatif-video-maker/actions/artifacts/" + artifact.id + "/zip";
  const artifactRedirect = UrlFetchApp.fetch(artifactApiUrl, {
    method: "get",
    headers: {
      Authorization: "Bearer " + PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN"),
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    },
    followRedirects: false,
    muteHttpExceptions: true
  });
  const redirectCode = artifactRedirect.getResponseCode();
  if (redirectCode !== 302 && redirectCode !== 301) {
    throw new Error("GitHub gagal memberikan tautan unduhan artifact (HTTP " + redirectCode + "): " +
      artifactRedirect.getContentText().slice(0, 300));
  }
  const redirectHeaders = artifactRedirect.getAllHeaders();
  const artifactDownloadUrl = redirectHeaders.Location || redirectHeaders.location;
  if (!artifactDownloadUrl) throw new Error("GitHub tidak memberikan alamat unduhan artifact.");
  // The signed URL is fetched without forwarding GitHub Authorization.
  const zipResponse = UrlFetchApp.fetch(artifactDownloadUrl, {
    method: "get",
    followRedirects: true,
    muteHttpExceptions: true
  });
  if (zipResponse.getResponseCode() < 200 || zipResponse.getResponseCode() >= 300) {
    throw new Error("Unduhan artifact gagal (HTTP " + zipResponse.getResponseCode() + "): " +
      zipResponse.getContentText().slice(0, 300));
  }
  const files = Utilities.unzip(zipResponse.getBlob());
  const jsonFile = files.find(file => /(^|\/)transcription\.json$/i.test(file.getName()));
  if (!jsonFile) throw new Error("transcription.json tidak ditemukan di dalam artifact GitHub.");
  const rawTranscription = JSON.parse(jsonFile.getDataAsString("UTF-8"));
  // Editor hanya membutuhkan frasa subtitle dan waktunya. Jangan kirim seluruh
  // word-level diagnostics karena itu bisa melampaui batas CacheService/JSONP.
  const transcription = {
    model: String(rawTranscription.model || "small"),
    language: String(rawTranscription.language || "id"),
    duration: Number(rawTranscription.duration) || 0,
    subtitle_phrases: Array.isArray(rawTranscription.subtitle_phrases)
      ? rawTranscription.subtitle_phrases
      : []
  };
  if (!transcription.subtitle_phrases.length) {
    throw new Error("Whisper selesai, tetapi tidak menghasilkan subtitle bertimestamp.");
  }
  const result = { ok: true, status: "completed", jobId: jobId, transcription: transcription };
  const serialized = JSON.stringify(result);
  if (serialized.length > 95000) throw new Error("Hasil subtitle masih terlalu besar untuk dikirim ke editor.");
  cache.put(resultKey, serialized, 21600);
  cache.put(jobKey, JSON.stringify({ ok: true, status: "completed", jobId: jobId, runId: run.id }), 21600);
  return result;
}
