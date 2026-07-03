/**
 * gdrive-sync.js (เวอร์ชันสำหรับตรวจสอบระบบ)
 */

const GDRIVE_CLIENT_ID = "514607683553-v15ro4a8l2e3aojj573ta5q1tiidsh7n.apps.googleusercontent.com";
const GDRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const GDRIVE_FILE_NAME = "app-data-ถนัดตวง.json";
const GDRIVE_MIME_TYPE = "application/json";
const GDRIVE_REDIRECT_URI = window.location.origin + window.location.pathname;

let gdriveTokenClient = null;
let gdriveAccessToken = null;
let gdriveGapiReady = false;

function initGoogleDriveClient() {
  console.log("[DEBUG 1] เริ่มฟังก์ชัน initGoogleDriveClient");
  return new Promise((resolve) => {
    gapi.load("client", async () => {
      console.log("[DEBUG 1.1] gapi.load('client') ทำงานเสร็จสิ้น");
      await gapi.client.init({
        discoveryDocs: ["https://www.googleapis.com/discovery/v1/apis/drive/v3/rest"],
      });
      gdriveGapiReady = true;
      console.log("[DEBUG 1.2] gapi.client.init ตั้งค่าเสร็จสิ้น");
      resolve();
    });

    gdriveTokenClient = google.accounts.oauth2.initTokenClient({
      client_id: GDRIVE_CLIENT_ID,
      scope: GDRIVE_SCOPE,
      callback: "", 
    });
    console.log("[DEBUG 1.3] initTokenClient สร้างสำเร็จ");
  });
}

function checkAndParseTokenFromUrl() {
  const hash = window.location.hash;
  console.log("[DEBUG 2] ตรวจสอบ Token จาก URL hash:", hash ? "มีข้อมูล hash" : "ไม่มีข้อมูล hash");
  if (hash) {
    const params = new URLSearchParams(hash.substring(1));
    const accessToken = params.get("access_token");
    if (accessToken) {
      gdriveAccessToken = accessToken;
      gapi.client.setToken({ access_token: gdriveAccessToken });
      console.log("[DEBUG 2.1] พบ Access Token บน URL และตั้งค่าให้ gapi สำเร็จ");
      window.history.replaceState({}, document.title, window.location.pathname);
      return true;
    }
  }
  return false;
}

function requestGoogleDriveAccess(mode) {
  console.log(`[DEBUG 3] เข้าสู่ requestGoogleDriveAccess (mode: ${mode})`);
  return new Promise((resolve, reject) => {
    if (gdriveAccessToken) {
      console.log("[DEBUG 3.1] พบ gdriveAccessToken ในหน่วยความจำเดิมอยู่แล้ว");
      resolve(gdriveAccessToken);
      return;
    }

    if (checkAndParseTokenFromUrl()) {
      console.log("[DEBUG 3.2] ผ่านการตรวจสอบ Token จาก URL");
      resolve(gdriveAccessToken);
      return;
    }

    const storageKey = APP_STORAGE_KEY + "-google-" + mode;
    if(localStorage.getItem(storageKey)) {
      console.log(`[DEBUG 3.3] พบว่ามีคีย์ ${storageKey} ใน localStorage อยู่ก่อนแล้ว (ยกเลิกการทำงานเพื่อป้องกัน Loop)`);
      localStorage.removeItem(storageKey);
      reject(new Error("ป้องกันการ Redirect ซ้ำซ้อน"));
      return;
    }

    console.log("[DEBUG 3.4] ไม่พบ Token ระบบกำลังเริ่มเปลี่ยนเส้นทาง (Redirect) ไปที่ Google Authen");
    localStorage.setItem(storageKey, Date.now());
    const authUrl =
      `https://accounts.google.com/o/oauth2/v2/auth?` +
      `client_id=${encodeURIComponent(GDRIVE_CLIENT_ID)}` +
      `&redirect_uri=${GDRIVE_REDIRECT_URI}` +
      `&response_type=token` +
      `&scope=${encodeURIComponent(GDRIVE_SCOPE)}` +
      `&prompt=consent`;

    window.location.href = authUrl;
  });
}

async function findAppFileOnDrive() {
  console.log("[DEBUG 4] เริ่มค้นหาไฟล์บน Drive ด้วยชื่อ:", GDRIVE_FILE_NAME);
  const response = await gapi.client.drive.files.list({
    q: `name='${GDRIVE_FILE_NAME}' and trashed=false`,
    fields: "files(id, name, modifiedTime)",
    spaces: "drive",
  });
  const files = response.result.files;
  console.log("[DEBUG 4.1] ผลการค้นหาไฟล์พบบรรทัดข้อมูลจำนวน:", files ? files.length : 0);
  if (files && files.length > 0) {
    return files[0].id;
  }
  return null;
}

async function loadFromGoogleDrive() {
  console.log("[DEBUG 5] >>> เริ่มทำงานฟังก์ชัน loadFromGoogleDrive <<<");
  loadingScreen(true);

  try {
    await requestGoogleDriveAccess('load');
    console.log("[DEBUG 5.1] ผ่านขั้นตอนขอสิทธิ์การเข้าถึงข้อมูลสำเร็จ");

    const fileId = await findAppFileOnDrive();
    if (!fileId) {
      console.log("[DEBUG 5.2] ไม่พบไฟล์บน Google Drive");
      alert(`⚠️ ไม่พบไฟล์ข้อมูลของแอปถนัดตวง ${GDRIVE_FILE_NAME} บน Google Drive`);
      return;
    }

    console.log("[DEBUG 5.3] พบไฟล์บน Drive ID:", fileId, "กำลังส่งคำขอเรียกดูเนื้อหา");
    const response = await gapi.client.drive.files.get({
      fileId: fileId,
      alt: "media",
    });

    loadingScreen(false);

    const parsed = JSON.parse(response.body);
    console.log("[DEBUG 5.4] อ่านและแปลงไฟล์ JSON สำเร็จ ส่งต่อไปที่ processImportedData");
    const mode = 'replace'; 
    processImportedData(parsed, mode);
  } catch (error) {
    loadingScreen(false);
    console.error("[DEBUG 5.ERROR] เกิดข้อผิดพลาดในกระบวนการโหลดข้อมูล:", error);
    alert("❌ อ่านข้อมูลจาก Google Drive ไม่สำเร็จ");
  }
}

async function saveToGoogleDrive() {
  console.log("[DEBUG 6] >>> เริ่มทำงานฟังก์ชัน saveToGoogleDrive <<<");
  loadingScreen(true);

  try {
    await requestGoogleDriveAccess('save');
    console.log("[DEBUG 6.1] ผ่านขั้นตอนขอสิทธิ์การเข้าถึงข้อมูลสำเร็จ");

    const fileId = await findAppFileOnDrive();
    const fileContent = JSON.stringify(appData);
    const boundary = "-------gdrivesyncboundary";
    const metadata = { name: GDRIVE_FILE_NAME, mimeType: GDRIVE_MIME_TYPE };

    const multipartBody =
      `--${boundary}\r\n` +
      "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
      JSON.stringify(metadata) +
      `\r\n--${boundary}\r\n` +
      `Content-Type: ${GDRIVE_MIME_TYPE}\r\n\r\n` +
      fileContent +
      `\r\n--${boundary}--`;

    const path = fileId
      ? `/upload/drive/v3/files/${fileId}?uploadType=multipart`
      : "/upload/drive/v3/files?uploadType=multipart";
    const method = fileId ? "PATCH" : "POST";

    await gapi.client.request({
      path: path,
      method: method,
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body: multipartBody,
    });

    alert("✅ บันทึกข้อมูลลง Google Drive เรียบร้อยแล้ว");
    loadingScreen(false);
    switchView('view-home');
  } catch (error) {
    loadingScreen(false);
    console.error("[DEBUG 6.ERROR] เกิดข้อผิดพลาดในกระบวนการบันทึกข้อมูล:", error);
    alert("❌ บันทึกข้อมูลลง Google Drive ไม่สำเร็จ");
  }
}

/**
 * สำหรับการแสดง loading screen เมื่อ google drive api กำลังทำงาน
 * @param {boolean} isDisplay กำหนดว่าให้แสดงหรือไม่แสดง loading screen 
 */
function loadingScreen(isDisplay) {
  const div = document.getElementById('loading-screen');
  if(!div) return;

  div.style.display= isDisplay?"block":"none";
}


// ส่วนควบคุมหลักเมื่อโหลดหน้าเว็บ
window.addEventListener("load", async () => {
  console.log("[DEBUG 7] เหตุการณ์ window 'load' ทำงาน");
  await initGoogleDriveClient();

  const saveBtn = document.getElementById("save-to-gdrive");
  if (saveBtn) {
    saveBtn.addEventListener("click", saveToGoogleDrive);
    console.log("[DEBUG 7.1] ผูกปุ่มบันทึกข้อมูลสำเร็จ");
  }

  const loadBtn = document.getElementById("load-from-gdrive");
  if (loadBtn) {
    loadBtn.addEventListener("click", loadFromGoogleDrive);
    console.log("[DEBUG 7.2] ผูกปุ่มโหลดข้อมูลสำเร็จ");
  }

  const hasToken = checkAndParseTokenFromUrl();
  const gdriveLoad = localStorage.getItem(APP_STORAGE_KEY + "-google-load");
  const gdriveSave = localStorage.getItem(APP_STORAGE_KEY + "-google-save");

  console.log(`[DEBUG 7.3] ตรวจสอบค่าก่อนประมวลผลอัตโนมัติ: hasToken=${hasToken}, gdriveLoad=${gdriveLoad}, gdriveSave=${gdriveSave}`);

  if (gdriveLoad) {
    console.log("[DEBUG 7.4] พบคีย์กระบวนการโหลดข้อมูลค้างอยู่ กำลังเคลียร์คีย์");
    localStorage.removeItem(APP_STORAGE_KEY + "-google-load");
    const diffTime = Date.now() - parseInt(gdriveLoad);
    console.log(`[DEBUG 7.5] ตรวจสอบเวลาที่ห่างกัน: ${diffTime} ms (ไม่ควรเกิน 15 นาที)`);
    if (diffTime <= 15 * 60 * 1000 && hasToken) {
      console.log("[DEBUG 7.6] เงื่อนไขถูกต้องครบถ้วน กำลังสั่งเรียกใช้งาน loadFromGoogleDrive() โดยอัตโนมัติ");
      await loadFromGoogleDrive();
      return;
    }
  }

  if (gdriveSave) {
    console.log("[DEBUG 7.7] พบคีย์กระบวนการบันทึกข้อมูลค้างอยู่ กำลังเคลียร์คีย์");
    localStorage.removeItem(APP_STORAGE_KEY + "-google-save");
    const diffTime = Date.now() - parseInt(gdriveSave);
    if (diffTime <= 15 * 60 * 1000 && hasToken) {
      console.log("[DEBUG 7.8] เงื่อนไขถูกต้องครบถ้วน กำลังสั่งเรียกใช้งาน saveToGoogleDrive() โดยอัตโนมัติ");
      await saveToGoogleDrive();
      return;
    }
  }
});