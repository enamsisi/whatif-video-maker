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
- Gunakan palet warna terbatas yang harmonis dan sedikit hangat agar cocok dengan kertas tua. Warna objek tetap jelas dan mudah dibedakan; jangan membuat semua objek cokelat atau kusam.
- Jaga ketebalan garis, teknik pewarnaan, tingkat detail, tekstur, pencahayaan, dan nuansa warna tetap sama dari gambar pertama sampai terakhir.
- Hasil harus terasa seperti ilustrasi dalam ensiklopedia atau buku pengetahuan bergambar yang dibuat oleh satu ilustrator, bukan kumpulan gambar dari sumber atau gaya berbeda.
- Jika karakter, makhluk, benda, atau lokasi yang sama muncul lagi, pertahankan ciri visual dan desainnya. Sebutkan kembali ciri pentingnya secara konsisten pada deskripsi gambar berikutnya.
- Gambar harus berupa ilustrasi utuh dengan latar halaman yang menyatu. Bukan kolase panel, bukan kumpulan ikon terpisah, bukan sprite, dan bukan objek 3D.
- Format ${format}; jika 9:16, susun ilustrasi secara portrait dan pastikan subjek utama tetap terlihat utuh.
- Sudut pandang orang ketiga. Narator hanya berupa suara voice-over dan tidak boleh tampil sebagai karakter.
- Jangan menampilkan teks, label, judul, watermark, logo, atau tulisan acak di dalam ilustrasi, kecuali informasi tertulis memang mutlak diperlukan untuk menjelaskan materi.

PRINSIP UTAMA: GAMBAR HARUS MEMPERLIHATKAN APA YANG SEDANG DICERITAKAN:
- Setiap gambar wajib menggambarkan objek, proses, hubungan sebab-akibat, tempat, atau dampak yang benar-benar disebutkan dalam bagian narasi terkait.
- Jangan hanya menggambarkan suasana umum, orang yang sedang berpikir, orang yang sedang berbicara, atau pemandangan dekoratif jika itu tidak menjelaskan isi narasi.
- Pilih visual yang paling informatif dan konkret. Jika narasi menjelaskan proses di dalam tubuh, bumi, mesin, atau benda, gambarkan proses atau bagian dalamnya dengan cara ilustratif yang mudah dipahami.
- Jika narasi menyebut angka, perbandingan, perubahan, atau akibat, visualisasikan informasi tersebut secara relevan tanpa mengarang data baru.
- Jangan menambahkan objek, peristiwa, karakter, atau akibat yang tidak didukung oleh narasi.
- Satu gambar boleh memuat beberapa elemen jika semuanya menjelaskan satu gagasan yang sama. Jangan memaksakan satu gambar untuk materi yang membutuhkan penjelasan visual berbeda.

ATURAN MEMBAGI NARASI MENJADI GAMBAR:
- Baca dan pahami seluruh narasi dari awal sampai akhir sebelum menyusun gambar.
- Bagi narasi menjadi bagian-bagian pendek yang masing-masing dapat dijelaskan dengan satu ilustrasi utuh.
- Tentukan pembagian berdasarkan informasi yang disampaikan dan kebutuhan visual, bukan pergantian adegan film, lokasi dramatis, atau jumlah kalimat.
- Beberapa kalimat boleh digabung jika semuanya menjelaskan objek, proses, atau gagasan visual yang sama.
- Pecah bagian panjang ketika terdapat beberapa fakta, tahapan proses, objek, atau akibat berbeda yang lebih jelas jika ditampilkan dalam gambar terpisah.
- Durasi setiap gambar dihitung dari panjang bagian narasi yang diwakilinya dengan kecepatan baca voice-over Bahasa Indonesia yang wajar. Jangan membagi durasi rata secara otomatis.
- MAKSIMAL DURASI SATU GAMBAR ADALAH 5 DETIK. Tidak boleh ada gambar berdurasi lebih dari 5 detik.
- Jika bagian narasi membutuhkan lebih dari 5 detik untuk dibacakan, pecah menjadi beberapa gambar yang masing-masing menjelaskan bagian informasi secara berurutan.
- Bagian pendek boleh memiliki durasi kurang dari 5 detik. Jangan memperpanjang gambar hanya untuk memenuhi batas maksimal.
- Sebagai perkiraan awal, gunakan sekitar 2–3 kata per detik, lalu sesuaikan berdasarkan jeda dan kepadatan informasi. Pastikan seluruh kutipan narasi tercakup berurutan tanpa terlewat atau diulang.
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
VISUAL: deskripsi lengkap ilustrasi 2D yang secara langsung memperlihatkan isi narasi, termasuk objek/proses, bentuk, detail penting, dan latar kertas tua
KOMPOSISI: susunan ilustrasi pada halaman, posisi subjek, dan titik fokus
KAMERA: none
GERAKAN: none
LINGKUNGAN: latar atau konteks yang relevan, tetap menyatu dengan tampilan halaman kertas tua

ATURAN KELUARAN:
- Keluarkan storyboard saja tanpa pembuka atau penutup.
- Nomori gambar berurutan mulai dari ADEGAN 1. Label ADEGAN dipertahankan hanya agar sistem lama tetap kompatibel; maknanya adalah satu unit gambar ilustrasi, bukan adegan film.
- Setiap gambar harus bisa dibuat secara mandiri dan tetap terlihat sebagai bagian dari buku ilustrasi yang sama.
- Jangan membuat gerakan kamera, animasi, atau aksi yang tidak bisa ditampilkan oleh gambar statis.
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
