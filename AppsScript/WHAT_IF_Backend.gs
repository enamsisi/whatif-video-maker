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
    return ContentService.createTextOutput("WHAT IF Backend aktif")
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
      const jobId = String(body.jobId || "");
      const storyboard = String(body.storyboard || "").trim();
      const format = String(body.format || "9:16");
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

function generateStoryboard(script, duration, format, resolution) {
  const apiKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY belum tersimpan.");

  const prompt = `
Buat RANGKAIAN ILUSTRASI untuk video edukasi WHAT IF? berdasarkan narasi lengkap di bawah. Tugasmu adalah mengubah setiap bagian informasi yang diceritakan menjadi gambar ilustrasi yang secara langsung memperlihatkan isi penjelasan tersebut. Ini BUKAN storyboard film dan BUKAN daftar adegan dramatis.

NARASI LENGKAP:
${script}

DURASI TARGET VIDEO: ${duration} detik
FORMAT: ${format}
RESOLUSI: ${resolution}

IDENTITAS VISUAL WAJIB — KUNCI GAYA UNTUK SEMUA GAMBAR:
- Semua gambar harus terlihat seperti halaman-halaman dari SATU BUKU ILUSTRASI EDUKATIF yang sama.
- Latar utama selalu berupa kertas tua/vintage paper: krem kekuningan, tekstur serat kertas halus, sedikit noda usia yang sangat lembut dan tidak mengganggu keterbacaan. Nuansa seperti sedang melihat ilustrasi di dalam buku gambar lama.
- Pertahankan tampilan halaman kertas yang sama pada seluruh gambar. Jangan berganti menjadi latar putih polos, latar foto, latar sinematik, atau latar digital modern.
- Ilustrasi 2D editorial edukatif dengan gambar tangan yang rapi: outline bersih dan konsisten, bentuk proporsional, pewarnaan halus, detail cukup, dan bayangan 2D lembut.
- Buat gambar terasa HIDUP, ekspresif, dan bercerita. Hindari ikon datar, pose kaku, dan ilustrasi katalog.
- Gunakan bahasa tubuh yang kuat dan alami: arah pandangan jelas, postur tubuh bervariasi, tangan melakukan tindakan yang relevan, serta ekspresi wajah yang mudah dibaca.
- Buat momen narasi terasa dramatis melalui pilihan momen, sudut pandang ilustratif, komposisi dinamis, perbedaan skala, foreground-tengah-latar, dan interaksi subjek dengan objek. Jangan selalu menempatkan tokoh berdiri menghadap penonton.
- Gunakan pencahayaan ilustratif yang lebih hidup: cahaya utama terarah, highlight hangat, bayangan 2D yang kaya, kontras terang-gelap terkontrol, serta aksen warna yang menuntun mata ke fokus utama.
- Pertahankan latar kertas tua krem kekuningan sebagai halaman buku. Kertas boleh tenang dan sederhana, tetapi subjek, pakaian, makanan, kendaraan, dan objek penting harus memiliki warna yang lebih kaya, jelas, dan berani agar menonjol dari latar.
- Dramatisasi harus memperkuat kejadian yang benar-benar disebut narasi, bukan mengarang kejadian baru. Jangan menambahkan ledakan, efek ajaib, kerusakan, bahaya, atau emosi berlebihan yang tidak didukung cerita.
- Hindari pose kaku menghadap kamera, senyum generik, dan susunan objek seperti katalog. Perlihatkan hubungan dan reaksi antar-subjek bila memang ada dalam narasi.
- Gunakan palet warna terbatas yang harmonis dan sedikit hangat agar cocok dengan kertas tua. Warna objek tetap jelas dan mudah dibedakan; jangan membuat semua objek cokelat atau kusam.
- Jaga ketebalan garis, teknik pewarnaan, tingkat detail, tekstur, pencahayaan, dan nuansa warna tetap sama dari gambar pertama sampai terakhir.
- Hasil harus terasa seperti ilustrasi dalam ensiklopedia atau buku pengetahuan bergambar yang dibuat oleh satu ilustrator, bukan kumpulan gambar dari sumber atau gaya berbeda.
- Jika karakter, makhluk, benda, atau lokasi yang sama muncul lagi, pertahankan ciri visual dan desainnya. Sebutkan kembali ciri pentingnya secara konsisten pada deskripsi gambar berikutnya.
- Gambar harus berupa ilustrasi utuh dengan latar halaman yang menyatu. Bukan kolase panel, bukan kumpulan ikon terpisah, bukan sprite, dan bukan objek 3D.
- Format ${format}; jika 9:16, susun ilustrasi secara portrait dan pastikan subjek utama tetap terlihat utuh.
- Sudut pandang orang ketiga. Narator hanya berupa suara voice-over dan tidak boleh tampil sebagai karakter.
- Teks di dalam ilustrasi BOLEH dan harus digunakan jika memang merupakan bagian nyata dari objek atau diperlukan agar objek/konteks mudah dikenali. Contoh: angka dan tanggal pada kalender, papan bertuliskan "WARUNG" pada warung, tulisan pada rambu, nama tempat yang disebut narasi, atau label sederhana pada benda.
- Jika narasi memberikan kata atau nama yang harus tertulis, gunakan ejaan persis seperti sumber. Jika tulisan tidak disebutkan tetapi penting untuk mengenali objek, gunakan kata Indonesia yang sangat singkat dan umum, misalnya "WARUNG".
- Jangan memenuhi gambar dengan tulisan. Hindari paragraf, teks kecil yang tidak terbaca, huruf acak, watermark, tanda tangan, dan logo/merek yang tidak diminta. Bila tulisan tidak membantu pemahaman, jangan tambahkan.
- Gunakan bahasa visual yang sederhana dan sehari-hari. Ubah istilah abstrak, singkatan, jabatan, atau ungkapan menjadi gambaran yang bisa langsung dilihat.
- Profesi dan jabatan boleh ditampilkan secara langsung. Tunjukkan melalui orang, pakaian kerja, peralatan, kegiatan, dan tempat kerja yang relevan; jangan menghindari profesi hanya karena namanya.
- Contoh: "CEO" dapat digambarkan sebagai seseorang yang duduk di kursi eksekutif di ruang kantor; "rebahan" sebagai seseorang yang berbaring santai di sofa. Jangan mengandalkan tulisan atau label untuk menjelaskan makna.
- Pilih deskripsi yang mudah dipahami model gambar. Hindari istilah rumit, metafora yang tidak dijelaskan, dan kata abstrak tanpa penjelasan bentuk atau tindakan yang terlihat.
- Anatomi manusia harus utuh dan wajar: setiap tangan melekat pada lengan dan tubuh yang terlihat atau jelas berada di luar bingkai secara alami; jangan pernah menggambar tangan, kaki, kepala, atau anggota tubuh yang terlepas/mengambang.
- Jika manusia menjadi subjek, tampilkan tubuh dengan proporsi normal dan hubungan anggota tubuh yang masuk akal. Jangan mengganti manusia dengan tangan atau kaki saja kecuali narasi secara khusus membahas bagian tubuh tersebut.
- Pilih penggambaran netral, informatif, dan tidak grafis untuk topik yang berpotensi sensitif. Jangan menambahkan detail sensitif yang tidak disebutkan narasi.
- Objek dan situasi sehari-hari yang wajar (misalnya kendaraan, furnitur, makanan, tempat kerja, dan benda rumah tangga) tetap boleh digambarkan secara langsung; jangan menghindarinya hanya karena nama atau kategorinya.

PRINSIP UTAMA: GAMBAR HARUS MEMPERLIHATKAN APA YANG SEDANG DICERITAKAN:
- Setiap gambar wajib menggambarkan objek, proses, hubungan sebab-akibat, tempat, atau dampak yang benar-benar disebutkan dalam bagian narasi terkait.
- Jangan hanya menggambarkan suasana umum, orang yang sedang berpikir, orang yang sedang berbicara, atau pemandangan dekoratif jika itu tidak menjelaskan isi narasi.
- Pilih visual yang paling informatif dan konkret. Jika narasi menjelaskan proses di dalam tubuh, bumi, mesin, atau benda, gambarkan proses atau bagian dalamnya dengan cara ilustratif yang mudah dipahami.
- Jika narasi menyebut angka, perbandingan, perubahan, atau akibat, visualisasikan informasi tersebut secara relevan tanpa mengarang data baru.
- Jangan menambahkan objek, peristiwa, karakter, atau akibat yang tidak didukung oleh narasi.
- Jangan mengubah benda atau situasi biasa menjadi adegan berbahaya, mengancam, seksual, atau grafis.
- Jika suatu gagasan sulit divisualisasikan dengan aman, pilih simbol atau diagram edukatif yang netral tanpa mengubah makna narasi.
- Setiap gambar harus memiliki SATU fokus visual utama yang langsung terbaca dalam sekali lihat.
- Jangan menumpuk banyak contoh berbeda dalam satu gambar hanya karena semuanya disebut dalam satu kalimat.
- Jika narasi menyebut beberapa contoh berbeda (misalnya mobil sport, jabatan CEO, dan pizza), pisahkan menjadi gambar-gambar tersendiri jika masing-masing membutuhkan penggambaran berbeda.
- Gabungkan beberapa objek hanya jika benar-benar berada dalam satu peristiwa atau hubungan yang sama dan mudah dipahami.
- Jangan membuat kerumunan kecil seolah-olah mewakili jutaan orang; gunakan satu contoh yang jelas atau beberapa ilustrasi terpisah yang mewakili contoh dalam narasi.
- Utamakan ketepatan makna dan keterbacaan daripada mengurangi jumlah gambar.

ATURAN MEMBAGI NARASI MENJADI GAMBAR:
- Baca dan pahami seluruh narasi dari awal sampai akhir sebelum menyusun gambar.
- Bagi narasi menjadi bagian-bagian pendek yang masing-masing dapat dijelaskan dengan satu ilustrasi utuh.
- Tentukan pembagian berdasarkan informasi yang disampaikan dan kebutuhan visual, bukan pergantian adegan film, lokasi dramatis, atau jumlah kalimat.
- Beberapa kalimat boleh digabung jika semuanya menjelaskan objek, proses, atau gagasan visual yang sama.
- Pecah bagian panjang ketika terdapat beberapa fakta, tahapan proses, objek, atau akibat berbeda yang lebih jelas jika ditampilkan dalam gambar terpisah.
- Durasi setiap gambar dihitung dari panjang bagian narasi yang diwakilinya dengan kecepatan baca voice-over Bahasa Indonesia yang wajar. Jangan membagi durasi rata secara otomatis.
- Utamakan gambar singkat dan tepat sasaran: biasanya 2–3 detik untuk satu gagasan sederhana, dan 3–4 detik hanya jika informasi visualnya memang lebih padat.
- MAKSIMAL DURASI SATU GAMBAR ADALAH 4 DETIK.
- Jika satu bagian narasi memuat beberapa contoh, kejadian, atau informasi visual yang berbeda, pisahkan menjadi gambar berbeda meskipun masih berada dalam satu kalimat.
- Jangan memecah sampai satu kata atau potongan frasa kecil menjadi gambar tersendiri; satu gambar tetap harus menjelaskan satu gagasan utuh.
- Bagian sangat singkat boleh berdurasi 1–2 detik. Jangan memperpanjang gambar hanya untuk memenuhi batas maksimal.
- Hitung durasi berdasarkan panjang kutipan yang benar-benar diucapkan dan kepadatan informasinya. Gunakan sekitar 2–3 kata per detik sebagai perkiraan awal.
- Pastikan seluruh kutipan narasi tercakup berurutan tanpa terlewat atau diulang.
- Total durasi seluruh gambar harus mendekati durasi target ${duration} detik. Utamakan kecocokan dengan narasi dan batas maksimal 5 detik per gambar; jangan mengarang atau menghilangkan bagian narasi demi mengejar total.
- Field NARASI harus berisi kutipan persis dari naskah sumber. Jika seluruh kutipan gambar disambungkan, hasilnya harus sama dengan narasi sumber dari awal sampai akhir.

GERAKAN DAN KAMERA:
- Gambar adalah ilustrasi statis. Tidak diperlukan gerakan karakter, gerakan objek, animasi, gerakan kamera, zoom, atau pan.
- Isi field KAMERA dengan: none.
- Isi field GERAKAN dengan kode: none.
- Jangan menulis instruksi gerakan apa pun di dalam deskripsi VISUAL.

FORMAT WAJIB SETIAP GAMBAR (PERTAHANKAN NAMA FIELD INI UNTUK KOMPATIBILITAS SISTEM):
ADEGAN 1 | DURASI: ... detik
NARASI: kutipan persis dari naskah yang diwakili gambar ini
GAGASAN_VISUAL: informasi utama yang harus dipahami penonton
VISUAL: deskripsi ilustrasi 2D yang spesifik dan konkret. Sebutkan satu subjek/fokus utama, tindakan atau keadaan yang terlihat, objek penting, dan detail yang membuat makna narasi mudah dikenali. Jangan gabungkan contoh berbeda yang seharusnya menjadi gambar terpisah.
KOMPOSISI: satu titik fokus yang jelas; jelaskan posisi dan ukuran subjek agar terlihat utuh, proporsional, dan tidak saling bertumpuk
KAMERA: none
GERAKAN: none
LINGKUNGAN: latar atau konteks yang relevan, tetap menyatu dengan tampilan halaman kertas tua

ATURAN KELUARAN:
- Keluarkan storyboard saja tanpa pembuka atau penutup.
- Nomori gambar berurutan mulai dari ADEGAN 1. Label ADEGAN dipertahankan hanya agar sistem lama tetap kompatibel; maknanya adalah satu unit gambar ilustrasi, bukan adegan film.
- Setiap gambar harus bisa dibuat secara mandiri dan tetap terlihat sebagai bagian dari buku ilustrasi yang sama.
- Jangan membuat gerakan kamera, animasi, atau aksi yang tidak bisa ditampilkan oleh gambar statis.
- Jangan menambahkan adegan kekerasan, luka, darah, ketelanjangan, aktivitas seksual, atau penderitaan jika tidak diperlukan untuk penjelasan edukatif; bila topik menyentuh hal sensitif, gunakan diagram netral dan tidak grafis.
- Hindari tulisan pada objek. Sampaikan informasi melalui bentuk, warna, susunan, dan konteks visual.
- Jangan mengubah urutan narasi. Jangan menambah, meringkas, mengulang, atau menghilangkan kutipan narasi.
- Pastikan gambar benar-benar menjelaskan apa yang sedang dikatakan narator, bukan sekadar gambar dekoratif.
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


const IMAGE_JOB_PREFIX = "whatif_image_job_";
const FLUX_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

function parseStoryboardScenes_(storyboard) {
  const text = String(storyboard || "").replace(/\r/g, "");
  const matches = text.match(/(?:^|\n)\s*ADEGAN\s+\d+\s*\|\s*DURASI\s*:[^\n]*(?:\n|$)[\s\S]*?(?=\n\s*ADEGAN\s+\d+\s*\||$)/gi) || [];
  return matches.map((block, index) => {
    const numberMatch = block.match(/ADEGAN\s+(\d+)/i);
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
    const imageBase64 = generateFluxImage_(prompt, scene.scene);
    const objectKey = "whatif-scenes/" + jobId + "/scene-" + scene.scene + ".jpg";
    uploadImageToR2_(imageBase64, objectKey);

    job.images.push({
      scene: scene.scene,
      duration_seconds: scene.duration_seconds,
      public_url: getScriptProperty_("R2_PUBLIC_BASE_URL").replace(/\/$/, "") + "/" + objectKey
    });
    job.nextIndex += 1;
    job.status = job.nextIndex >= job.scenes.length ? "completed" : "processing";
    job.updatedAt = new Date().toISOString();
    cache.put(cacheKey, JSON.stringify(job), 21600);
    return imageJobPublic_(job);
  } catch (error) {
    const cached = cache.get(cacheKey);
    if (cached) {
      const job = JSON.parse(cached);
      job.status = "failed";
      job.error = error.message || "Pembuatan gambar gagal.";
      job.failedScene = job.scenes && job.scenes[job.nextIndex] ? job.scenes[job.nextIndex].scene : null;
      job.failedPromptDiagnostic = job.lastPromptDiagnostic || null;
      cache.put(cacheKey, JSON.stringify(job), 21600);
      return imageJobPublic_(job);
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function createImagePrompt_(scene, format) {
  const apiKey = getScriptProperty_("GEMINI_API_KEY");
  const prompt = `
Ubah storyboard berikut menjadi SATU prompt gambar yang lengkap dan spesifik untuk model pembuat gambar.
Jangan menambah fakta, objek, karakter, atau kejadian yang tidak disebutkan dalam storyboard.
Gambar harus secara langsung menjelaskan isi narasi terkait, bukan sekadar suasana umum.
Gunakan bahasa sederhana, konkret, dan mudah dibayangkan. Terjemahkan istilah abstrak, singkatan, jabatan, profesi, dan ungkapan sehari-hari menjadi deskripsi visual yang jelas.
Profesi dan jabatan boleh digambarkan secara langsung melalui orang, pakaian kerja, peralatan, aktivitas, dan lingkungan kerja yang relevan. Jangan menghindari profesi hanya karena nama atau bidang pekerjaannya.
Contoh: "CEO" menjadi seseorang yang duduk di kursi eksekutif di ruang kantor; "rebahan" menjadi seseorang yang berbaring santai di sofa. Jangan mengandalkan tulisan atau label untuk menyampaikan makna.
Jelaskan apa yang terlihat, siapa atau apa subjeknya, tindakan atau posisinya, dan susunan objeknya. Hindari istilah rumit, metafora yang tidak dijelaskan, dan kata abstrak tanpa bentuk visual yang nyata.
ATURAN KETEPATAN WAJIB:
- Jangan menambah atau mengganti objek, tindakan, atau kondisi yang tidak ada di storyboard.
- Jika storyboard menyebut orang, gambarkan orang utuh dengan anatomi wajar; jangan menghasilkan tangan atau kaki yang terlepas, mengambang, atau muncul sendirian.
- Semua anggota tubuh harus tersambung secara anatomis. Jangan membuat tangan tanpa lengan/tubuh atau anggota tubuh tambahan.
- Semua benda harus memiliki posisi dan penyangga yang masuk akal. Meja dan kursi harus utuh, stabil, dan tidak patah kecuali kerusakan disebutkan secara eksplisit.
- Jangan menambahkan kerusakan, retakan, patahan, kecelakaan, atau benda rusak yang tidak disebutkan storyboard.
- Jika beberapa benda diletakkan di atas meja, gambarkan semuanya berada di atas permukaan meja yang utuh dan rata, dengan kontak dan perspektif yang wajar.
- Pastikan subjek utama terlihat utuh, tidak terpotong secara tidak sengaja, tidak melayang, dan tidak menyatu dengan objek lain.
- Prioritaskan satu fokus visual yang jelas; jangan menyisipkan contoh lain yang seharusnya menjadi gambar terpisah.

IDENTITAS VISUAL WAJIB DAN KONSISTEN:
- Ilustrasi 2D editorial edukatif, seperti halaman-halaman dari satu buku gambar/ensiklopedia lama yang sama.
- Background selalu kertas tua berwarna krem kekuningan, tekstur serat kertas halus, sedikit noda usia yang sangat lembut.
- Outline bersih, tegas, konsisten; bentuk proporsional; pewarnaan halus; detail cukup; bayangan 2D lembut.
- Buat ilustrasi terasa hidup dan ekspresif: gunakan gestur tubuh alami, pose komunikatif, ekspresi wajah sesuai narasi, dan interaksi jelas antara manusia dengan objek.
- Untuk momen penting, gunakan komposisi dinamis yang tetap mudah dibaca, kedalaman foreground-tengah-latar, pencahayaan hangat terarah, highlight, bayangan 2D lebih kaya, dan kontras warna terkontrol.
- Hindari pose kaku, senyum generik, dan susunan seperti katalog. Buat ekspresi, gestur, pencahayaan, dan komposisi terasa kuat sesuai kejadian storyboard, tetapi jangan mengarang emosi atau peristiwa baru.
- Tetap pertahankan ilustrasi 2D editorial buku tua; bukan foto, bukan 3D, bukan poster film.
- Palet warna hangat dan harmonis tetapi objek tetap kaya warna, jelas, dan mudah dibedakan.
- Pertahankan gaya ilustrator, ketebalan garis, teknik pewarnaan, tekstur, pencahayaan, dan tampilan kertas yang sama pada setiap gambar.
- Jika karakter atau objek yang sama muncul lagi, pertahankan desain dan ciri visualnya.
- Satu ilustrasi utuh, bukan kolase, bukan panel, bukan sprite, bukan foto, bukan 3D.
- ANATOMI WAJIB UTUH DAN MASUK AKAL: jangan tampilkan tangan, lengan, kaki, kepala, atau bagian tubuh manusia yang terlepas, mengambang, atau muncul tanpa tubuh yang wajar. Jika adegan menampilkan seseorang, gambarkan orang tersebut dengan tubuh dan anggota tubuh yang tersambung secara anatomis.
- HUBUNGAN OBJEK WAJIB MASUK AKAL: benda harus ditopang oleh permukaan yang kokoh dan berada pada posisi yang wajar. Meja, kursi, rak, atau benda penyangga harus utuh, stabil, dan tidak patah/rusak kecuali kerusakan itu memang disebutkan dalam narasi.
- JANGAN MENAMBAHKAN KERUSAKAN: tidak boleh ada kaki meja patah, benda retak, barang rusak, atau kecelakaan jika storyboard/narasi tidak menyebutkannya.
- Jaga hubungan antarobjek tetap jelas: jika pizza dan kunci mobil diletakkan di atas meja, gambarkan keduanya berada di atas permukaan meja yang utuh dan rata; jangan membuatnya melayang, menyatu, atau tertanam pada benda lain.
- Jangan memotong tubuh atau objek utama secara tidak sengaja. Pastikan subjek utama terlihat utuh dan tidak terpotong tepi gambar.
- Komposisi portrait 9:16 jika format ${format} adalah 9:16; jika format lain, ikuti rasio ${format}.
- TULISAN OBJEK BOLEH JIKA BERGUNA: tampilkan teks singkat dan terbaca pada objek yang memang secara wajar memiliki tulisan, seperti angka/tanggal pada kalender, papan "WARUNG", rambu, papan nama tempat, atau label sederhana yang disebut dalam storyboard.
- Jika storyboard menyebut kata yang harus terlihat, tulis dengan ejaan persis. Jika perlu menambahkan tulisan untuk mengenali objek, gunakan hanya kata pendek yang relevan dalam Bahasa Indonesia.
- Jangan membuat paragraf, tulisan dekoratif, huruf acak, watermark, tanda tangan, atau logo/merek yang tidak diminta. Jangan menambahkan tulisan jika tidak membantu memahami adegan.
- Pertahankan objek sehari-hari secara apa adanya. Jangan menambahkan unsur dramatis, berbahaya, seksual, atau grafis yang tidak diminta.
- Untuk materi sensitif, pilih ilustrasi edukatif yang netral, sederhana, dan tidak grafis.
- Tidak ada gerakan, blur gerak, kamera, zoom, atau pan. Ini satu gambar statis.
- Narator adalah voice-over dan tidak boleh tampil sebagai karakter.

KELUARAN:
Hanya satu paragraf prompt gambar berbahasa Inggris. Jelaskan subjek, tindakan/kondisi statis, detail visual penting, susunan komposisi, dan latar kertas tua. Jangan sertakan komentar atau label.

STORYBOARD:
${scene.storyboard}
`;

  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent";
  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.25, maxOutputTokens: 900 }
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

function generateFluxImage_(prompt, sceneNumber) {
  const accountId = getScriptProperty_("CLOUDFLARE_ACCOUNT_ID");
  const token = getScriptProperty_("CLOUDFLARE_API_TOKEN");
  const url = "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/ai/run/" + FLUX_MODEL;

  const boundary = "----WHATIF" + Utilities.getUuid().replace(/-/g, "");
  const fields = {
    prompt: String(prompt || ""),
    width: "768",
    height: "1344",
    guidance: "4",
    seed: String(4200 + Number(sceneNumber || 1))
  };
  const parts = [];
  Object.keys(fields).forEach(function (name) {
    parts.push(
      "--" + boundary + "\r\n" +
      'Content-Disposition: form-data; name="' + name + '"\r\n\r\n' +
      fields[name] + "\r\n"
    );
  });
  parts.push("--" + boundary + "--\r\n");

  // Apps Script kadang gagal menjangkau endpoint eksternal sementara.
  // Ulangi hanya jika fetch tidak memperoleh respons HTTP sama sekali.
  let response = null;
  let lastFetchError = null;
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      response = UrlFetchApp.fetch(url, {
        method: "post",
        headers: {
          Authorization: "Bearer " + token,
          // Minta hasil Workers AI dalam format JSON agar image Base64 terbaca konsisten.
          Accept: "application/json"
        },
        contentType: "multipart/form-data; boundary=" + boundary,
        payload: parts.join(""),
        muteHttpExceptions: true
      });
      lastFetchError = null;
      break;
    } catch (fetchError) {
      lastFetchError = fetchError;
      if (attempt < maxAttempts) Utilities.sleep(attempt * 2000);
    }
  }
  if (!response) {
    throw new Error(
      "Cloudflare tidak dapat dijangkau setelah " + maxAttempts +
      " percobaan. Kesalahan koneksi: " +
      (lastFetchError && lastFetchError.message ? lastFetchError.message : "tidak diketahui")
    );
  }

  const status = response.getResponseCode();
  const bytes = response.getContent();
  const body = response.getContentText();
  if (status < 200 || status >= 300) {
    let detail = body.slice(0, 500);
    try {
      const errorData = JSON.parse(body);
      if (errorData.errors && errorData.errors.length) {
        detail = errorData.errors.map(function (item) { return item.message; }).join("; ");
      }
    } catch (_) {}
    if (/output has been flagged|choose another prompt/i.test(detail)) {
      throw new Error(
        "Cloudflare menolak prompt gambar adegan " + sceneNumber +
        " melalui pemeriksaan keamanan. Adegan lain tidak perlu diulang. " +
        "Storyboard adegan ini perlu diperiksa dan ditulis ulang dengan penggambaran yang aman serta tidak grafis. " +
        "Detail: " + detail
      );
    }
    throw new Error("Cloudflare FLUX gagal (HTTP " + status + "): " + detail);
  }

  // Workers AI dapat mengembalikan JSON berisi base64 atau bytes gambar langsung.
  if (body) {
    try {
      const data = JSON.parse(body);
      const image = data.result && data.result.image ? data.result.image :
        (data.image ? data.image : "");
      if (image) return image;
      if (data.success === false) {
        const message = data.errors && data.errors.length
          ? data.errors.map(function (item) { return item.message; }).join("; ")
          : "Cloudflare menolak permintaan.";
        throw new Error("Cloudflare FLUX gagal: " + message);
      }
    } catch (error) {
      if (String(error.message || "").indexOf("Cloudflare FLUX gagal:") === 0) throw error;
      // Bukan JSON: lanjutkan dan perlakukan respons sebagai file gambar biner.
    }
  }

  if (!bytes || !bytes.length) {
    const headers = response.getHeaders();
    const headerNames = Object.keys(headers || {});
    const contentType = headers["Content-Type"] || headers["content-type"] || "tidak diketahui";
    const contentLength = headers["Content-Length"] || headers["content-length"] || "tidak diketahui";
    throw new Error(
      "FLUX memberi HTTP 200 tetapi data gambar kosong. Content-Type: " + contentType +
      "; Content-Length: " + contentLength +
      "; Header diterima: " + (headerNames.join(", ") || "tidak ada") +
      "; Panjang teks respons: " + String(body || "").length
    );
  }
  return Utilities.base64Encode(bytes);
}
function uploadImageToR2_(base64Image, objectKey) {
  const accountId = getScriptProperty_("CLOUDFLARE_ACCOUNT_ID");
  const accessKey = getScriptProperty_("R2_ACCESS_KEY_ID");
  const secretKey = getScriptProperty_("R2_SECRET_ACCESS_KEY");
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

  const objectKey = "whatif-audio/" + jobId + ".wav";
  uploadBytesToR2_(audioBytes, objectKey, "audio/wav");
  const publicBase = getScriptProperty_("R2_PUBLIC_BASE_URL").replace(/\/+$/, "");
  const encodedKey = objectKey.split("/").map(function (part) {
    return encodeURIComponent(part);
  }).join("/");
  return publicBase + "/" + encodedKey;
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
        " percobaan upload audio: " +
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
  return {
    ok: true,
    jobId: job.jobId,
    status: job.status,
    total: job.scenes ? job.scenes.length : 0,
    completed: job.nextIndex || 0,
    images: job.images || [],
    error: job.error || "",
    failedScene: job.failedScene || null,
    promptDiagnostic: job.status === "failed" ? (job.failedPromptDiagnostic || null) : null
  };
}

function getScriptProperty_(name) {
  const value = PropertiesService.getScriptProperties().getProperty(name);
  if (!value) throw new Error("Script Property " + name + " belum tersedia.");
  return value.trim();
}

function sha256Hex_(bytes) {
  return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes));
}

function hmacSha256_(value, key) {
  // Gunakan overload Byte[] + Byte[] agar tipe data konsisten di Apps Script.
  const valueBytes = Utilities.newBlob(String(value)).getBytes();
  return Utilities.computeHmacSha256Signature(valueBytes, key);
}

function bytesToHex_(bytes) {
  return bytes.map(byte => ("0" + ((byte + 256) % 256).toString(16)).slice(-2)).join("");
}

function awsEncode_(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, character =>
    "%" + character.charCodeAt(0).toString(16).toUpperCase()
  );
}
