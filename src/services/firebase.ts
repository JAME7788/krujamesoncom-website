import { initializeApp } from "firebase/app";
import { getFirestore, initializeFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

// เว็บไซต์นี้ใช้ฐานข้อมูลแยกจากเว็บโรงเรียน (Dedicated Learning Portal Database)
// หมายเหตุความปลอดภัย: firebaseConfig (apiKey ฯลฯ) ไม่ใช่ "ความลับ" —
// มันฝังอยู่ใน bundle ของทุก Firebase web app โดยธรรมชาติ
// การปกป้องข้อมูลจริงอยู่ที่ (1) Firestore Security Rules และ (2) App Check ด้านล่าง
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

const app = initializeApp(firebaseConfig);

// Firestore = หัวใจของแอป — เปิด ignoreUndefinedProperties เพื่อกัน field optional ที่เป็น undefined
// ทำการเขียนล้มทั้งเอกสาร และ fallback เป็น getFirestore(app) หากถูก init แล้ว (เช่น HMR/test)
const initDb = () => {
  try {
    return initializeFirestore(app, { ignoreUndefinedProperties: true });
  } catch {
    return getFirestore(app);
  }
};
export const db = initDb();

// Storage — ใช้เฉพาะ assignmentService — getStorage ไม่ throw ตอน init (lazy)
export const storage = getStorage(app);

// โหลด Firebase Auth แบบ lazy ในระบบครู เพื่อไม่ให้การตั้งค่า Auth ที่ผิด
// ทำให้หน้าสาธารณะทั้งเว็บล้มตั้งแต่เริ่มโหลด โดย getAuth() อาจ
// throw แบบ synchronous ทันทีถ้า API key ว่าง/ผิด → ทำให้ทั้งแอปโหลดไม่ขึ้น
// (เป็นต้นเหตุที่เว็บค้างหน้าโหลดเมื่อ env var บน Vercel หาย)
// จึงไม่ export getAuth แบบ eager เพื่อไม่ให้ปัญหา config ล้มทั้งเว็บอีก

// ---------------------------------------------------------------
// App Check — โหลด lazy หลัง export แล้ว ไม่อยู่ใน critical path
// เปิดใช้งาน: ใส่ VITE_RECAPTCHA_SITE_KEY ใน .env แล้วกด "Enforce"
// ที่ Firestore ใน Firebase Console (ดู SECURITY.md)
// ---------------------------------------------------------------
const appCheckSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
if (appCheckSiteKey && typeof window !== "undefined") {
  import("firebase/app-check")
    .then(({ initializeAppCheck, ReCaptchaV3Provider }) => {
      try {
        initializeAppCheck(app, {
          provider: new ReCaptchaV3Provider(appCheckSiteKey),
          isTokenAutoRefreshEnabled: true,
        });
      } catch (e) {
        console.warn("App Check init skipped:", e);
      }
    })
    .catch((e) => console.warn("App Check module load skipped:", e));
}

export default app;
