# วิธี Build ไฟล์ Android APK (ต่อ Bluetooth Classic HC-05 / HC-06 โดยตรง)

โปรเจกต์นี้เตรียมโครงสร้าง **Capacitor + Native Bluetooth Classic SPP Plugin** ไว้ให้ครบแล้ว โดยใช้หน้าตาแอปและกราฟชุดเดียวกับเวอร์ชันเว็บ 100%

---

## ไฟล์ที่เตรียมไว้ให้
- `package.json` — คำสั่งเตรียมไฟล์และ sync เข้า Capacitor
- `capacitor.config.json` — ค่าคอนฟิกแอป (`com.tc4roast.scope`, ชื่อ `TC4 Roast Scope`)
- `scripts/prepare-www.js` — คัดลอกไฟล์เว็บเข้าโฟลเดอร์ `www/`
- `android-plugin/BluetoothClassicPlugin.java` — ปลั๊กอิน native Bluetooth Classic SPP (ไม่ต้องลงไลบรารีเสริม)
- `android-plugin/MainActivity.java` — ลงทะเบียนปลั๊กอิน
- `android-plugin/AndroidManifest-permissions.xml` — สิทธิ์ Bluetooth สำหรับ Android 12+ และรุ่นเก่า

---

## ขั้นตอนสร้างไฟล์ APK บนเครื่อง (ใช้ Android Studio)

> เครื่องนี้ยังไม่มี Java / Android Studio ให้ติดตั้ง [Android Studio](https://developer.android.com/studio) ก่อนนะครับ

1. เปิด **Command Prompt / PowerShell** ในโฟลเดอร์นี้ (`c:\Users\user\Desktop\คั่วกาแฟ`) แล้วรัน:
   ```bat
   npm.cmd install
   npm.cmd run prepare-www
   npx.cmd cap add android
   ```
   *(ใช้ `npm.cmd` และ `npx.cmd` เพราะ PowerShell บล็อก `npm.ps1`)*

2. คัดลอกไฟล์ Native Plugin เข้าโปรเจกต์ Android:
   - คัดลอก `android-plugin\BluetoothClassicPlugin.java` → `android\app\src\main\java\com\tc4roast\scope\BluetoothClassicPlugin.java`
   - คัดลอก `android-plugin\MainActivity.java` → แทนที่ `android\app\src\main\java\com\tc4roast\scope\MainActivity.java`
   - เปิด `android\app\src\main\AndroidManifest.xml` แล้ววางสิทธิ์จาก `android-plugin\AndroidManifest-permissions.xml` ไว้ก่อนแท็ก `<application>`
   - (แนะนำ) เพิ่ม `android:screenOrientation="landscape"` ในแท็ก `<activity>` เพื่อให้เปิดแอปเป็นแนวนอนอัตโนมัติ

3. Sync และเปิดใน Android Studio:
   ```bat
   npm.cmd run cap:sync
   npx.cmd cap open android
   ```

4. ใน **Android Studio** รอ Gradle sync เสร็จ → กดเมนู:
   **Build → Build Bundle(s) / APK(s) → Build APK(s)**
   จะได้ไฟล์ `android\app\build\outputs\apk\debug\app-debug.apk` สำหรับนำไปติดตั้งบนมือถือ Android ได้เลยครับ

---

## วิธีใช้งานบนมือถือ Android
1. เปิด **ตั้งค่า Bluetooth** บนมือถือ → จับคู่ (Pair) กับ **HC-05 / HC-06** (PIN ปกติ `1234` หรือ `0000`)
2. เปิดแอป **TC4 Roast Scope** → กดปุ่ม `+` (หรือ `OFF`)
3. แอปจะเลือกโหมด **Android Bluetooth Classic** ให้อัตโนมัติ → กด **โหลดรายการ** → อนุญาตสิทธิ์ Bluetooth
4. เลือกอุปกรณ์ HC-05 / HC-06 → กด **เชื่อมต่อ / เริ่มใช้งาน**
5. ตรวจสอบว่าค่า `ET` / `BT` (index `0`, `1`) ขึ้นบนหน้าจอ LCD และกราฟเริ่มวิ่งได้เลยครับ
