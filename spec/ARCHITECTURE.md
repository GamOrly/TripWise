# TripWise – Architecture

**עדכון 09.12.2026 (שלב הבקאנד):** הוחלט: האתר כולו ב-Vercel (לא GitHub Pages); ספק ה-AI הוא Anthropic, Claude Haiku (לא Gemini); הפונקציה היא `api/generate-trip.js` (לא `api/ask.js`); משתמשים רבים עם הרשמה וכניסה בסיסמה (לא משתמשת אחת עם קישור במייל); מטמון מסלולים (`trips_cache`) ותמונות (`place_images`); התזכורת (n8n) נדחתה לאחרי ה-MVP. סדר הבנייה והפרטים: `spec/plans_backend/roadmap.md`.
**עודכנו ב-Milestone 1 של הבקאנד:** סעיפים 1, 2 (החלטות 1–3), 5, 8, 9, 11.1, 11.7 והנחה 1. בסעיף 6 עודכנו רק הספק ושם הפונקציה; הפירוט נכתב מחדש ב-Milestone 4. עד אז, בכל סתירה ה-roadmap קובע.

מבוסס על: `PRD.md`, `tech-stack.md` (אושר), `course-stack.md` ו-`product-10-definitions.md`.
עודכן: 14.10.2026 (שפת הממשק שונתה לאנגלית). עודכן: 25.10.2026 (התאמה לפידבק המרצה: מסך הטיול ומסך הסיכום אוחדו לדף אחד, ונוסף שאין אוטומציות ידניות). עודכן: 04.11.2026 (כניסה עם קישור במייל בלי סיסמה, לפי PRD ו-DESIGN מ-02.11.2026; שדה `arrival_time` בטיסה; סעיף 11: החלטות מבניית הפרונט שהבקאנד צריך לממש)

המסמך מתאר איך בונים את TripWise על ה-Technology Stack שאושר. הוא כתוב כך שאפשר לבנות לפיו. אין בו משימות, Milestones או לוחות זמנים.

---

## 1. סקירה

```
 Vercel: דפים סטטיים                         Vercel: פונקציה             חיצוני
 ┌──────────────────────────┐   POST     ┌────────────────────┐  fetch  ┌──────────────────┐
 │ HTML / CSS / JavaScript  │ ─────────▶ │ api/generate-trip  │ ──────▶ │ Anthropic (Haiku)│
 │ (supabase-js מ-CDN)      │  + JWT     │ (פונקציה אחת)      │ ──────▶ │ Wikipedia, Pexels│
 └───────┬──────────────────┘            └──────┬─────────────┘         └──────────────────┘
         │ Auth, וקריאה וכתיבה ישירה ל-trips (RLS)│ אימות JWT; מטמון ותמונות (service_role)
         ▼                                       ▼
 ┌──────────────────────────────────────────────────────────────┐
 │ Supabase: Auth + trips (RLS) + trips_cache, place_images     │
 └──────────────────────────────────────────────────────────────┘
```
התזכורת (n8n ו-Gmail, סעיף 7.3) נדחתה לאחרי ה-MVP.

**עקרונות**
1. כל הלוגיקה של המוצר בצד הלקוח ובפונקציה אחת. אין שרת נוסף.
2. הדפדפן מדבר ישירות עם Supabase, והאבטחה נאכפת ב-RLS ולא בהסתרת דפים.
3. הדפדפן לא מדבר עם Anthropic או עם Pexels אף פעם. כל קריאה למודל ולתמונות עוברת דרך הפונקציה.
4. חישוב, סינון ותאריכים נעשים בקוד. המודל מנסח ומציע, והקוד בודק ומאכיף.
5. הפונקציה לא כותבת לטבלת `trips`. היא כותבת רק לטבלאות המטמון והתמונות, ולספירת הקריאות היומית, שאין לדפדפן גישה אליהן (עודכן 09.12.2026).

---

## 2. החלטות ארכיטקטורה

כל החלטה כאן נבעה מפער שה-PRD לא סוגר. לכל אחת משפט הסבר.

| # | החלטה | למה |
|---|---|---|
| 1 | פונקציה אחת, `api/generate-trip.js` (עד 09.12.2026: `api/ask.js`), עם שדה `action` שקובע מה לעשות | הסטאק מחייב פונקציה אחת. Vercel ממליצה לא ליצור פונקציה נפרדת לכל נתיב |
| 2 | הפונקציה מאמתת את ה-JWT של Supabase בכל בקשה, ומגבילה כל משתמש ל-`AI_DAILY_LIMIT` קריאות למודל ביום. ההרשמה פתוחה, עם אישור מייל (עודכן 09.12.2026) | CORS הוא לא הגנה. בלי אימות ומגבלה, כל אחד שנרשם או שמכיר את הכתובת היה יכול לצרוך את הקרדיט של Anthropic |
| 3 | הדפדפן כותב ל-`trips` ישירות. הפונקציה כותבת רק למטמון, לתמונות ולספירה היומית, עם `service_role` (עודכן 09.12.2026) | הטיול של המשתמש מוגן ב-RLS ונכתב רק בשמו. המטמון משותף לכל המשתמשים, ולכן רק השרת קורא וכותב אותו |
| 4 | שורת הטיול נוצרת כ-`draft` מיד אחרי יצירה מוצלחת של 3 המסלולים, והופכת ל-`saved` בלחיצה על "Save" | רענון או חזרה אחורה לא יבזבזו קריאה נוספת למודל. המכסה בשכבה החינמית מוגבלת |
| 5 | התאריכים, מספר הימים ומגבלת הנסיעה מחושבים בקוד ונשלחים למודל כנתונים. המודל מחזיר רק `day_number`, והקוד מוסיף את התאריך | "אסור להניח כמות ימים שלא תואמת בדיוק" נאכף בקוד, לא בבקשה יפה |
| 6 | לסכמת ה-JSON נוספו שדות עזר (סעיף 6.3) | בלי `drive_hours` ו-`min_age` הקוד לא יכול לאכוף את מגבלות Safety & Fit. **זו הרחבה של הסכמה הקבועה, ולכן היא מסומנת לאישור** |
| 7 | הערת "Prices, hours and availability are estimates. Please check the official website." מוצגת כטקסט קבוע בממשק, לא כפלט של המודל | כך היא מופיעה תמיד, גם אם המודל שכח |
| 8 | מסך הטיול (F2) ומסך הסיכום (F20) הם דף אחד, `trip.html`. המסלול לפי ימים ומתג השיתוף למעלה, ומתחתם קטעים מתקפלים לטיסות, מלונות והערות (Should) | כך ב-PRD, ובהתאם לפידבק המרצה לצמצם מסכים. הקטעים המתקפלים שומרים על דף לא עמוס בנייד (סעיף 3.1) |
| 9 | טקסט שמגיע מהמודל או מהמשתמשת מוכנס ל-DOM רק עם `textContent`, אף פעם לא עם `innerHTML` | מונע הזרקת קוד (XSS) מפלט של מודל |
| 10 | אין הגבלה על אורך הטיול. בטיול ארוך מ-10 ימים מוצגת הודעה שהיצירה תיקח יותר זמן | יותר ימים פירושם פלט גדול יותר מהמודל, ולכן תגובה איטית יותר. הודעה מנהלת ציפיות בלי לחסום את המשתמשת |
| 11 | קישור שיתוף חושף את כל העמודות של השורה (סעיף 5.3) | RLS פועל ברמת שורה, לא ברמת עמודה. בממשק תופיע אזהרה על כך |
| 12 | הממשק והפלט של המודל באנגלית, והדף משמאל לימין (`lang="en" dir="ltr"`) | החלטת הבעלים ב-14.10.2026. `course-stack.md` עודכן בהתאם, באישור המרצה (ראו "סתירות והבהרות") |

### סתירות והבהרות שנמצאו

לא נמצאה סתירה חוסמת בין ה-PRD, עשרת ההיבטים וה-Technology Stack. נמצאו שתי נקודות שדרשו הבהרה, ושתיהן אושרו. נקודה שלישית נוספה אחרי שהבעלים שינתה את שפת הממשק:

1. **הנחה 7 ב-PRD (הגבלת קלט של כ-2,000 תווים)** לא מתיישבת עם דרישת "היום שלפני והיום שאחרי כהקשר נעול". שני ימים במבנה JSON יכולים לעבור 2,000 תווים. **ההכרעה כאן:** 2,000 תווים הם תקרה לשדות הטקסט החופשי (יעדים), וגוף הבקשה כולו מוגבל ל-30KB. הנחה 7 ב-PRD עודכנה בהתאם.
2. **שדות עזר בסכמה** (החלטה 6). עשרת ההיבטים מפרטים חמישה שדות קבועים. נוספו ארבעה שדות מבניים (`title`, `summary`, `name`, `day_number`) ושני שדות אכיפה (`drive_hours`, `min_age`).
3. **שפת הממשק (החלטה 12).** `course-stack.md` חייב במקור דף מימין לשמאל וגופן עברי. הבעלים החליטה ב-14.10.2026 שהאפליקציה תהיה באנגלית, ובדקה עם המרצה. `course-stack.md` ומסמך זה עודכנו בהתאם.

---

## 3. שלוש שכבות

### 3.1 צד לקוח (Presentation)
אתר סטטי ב-Vercel (עד 09.12.2026: GitHub Pages): HTML, CSS ו-JavaScript בלי framework ובלי כלי בנייה. ספריית `supabase-js` v2 נטענת מ-jsDelivr כמודול ESM בגרסה מדויקת, ב-`import` מתוך `js/supabase.js` (עודכן 09.12.2026, 5.1). סקריפטים של האפליקציה נטענים כ-`<script type="module">`.

| דף | תפקיד | מי רואה |
|---|---|---|
| `login.html` | טופס כניסה: שדה מייל בלבד. שולח קישור כניסה חד־פעמי למייל, ומציג "Check your email" | כולם |
| `index.html` | רשימת הטיולים השמורים. הטיול הקרוב ככרטיס גדול בראש. אם אין טיולים: הודעה ("No trips yet.") וכפתור "Create trip". אם אין session: מעבר ל-`login.html` | הבעלים |
| `create.html` | טופס יצירת טיול, וקריאה ליצירת 3 מסלולים | הבעלים |
| `compare.html?id=` | השוואת 3 המסלולים ובחירה באחד | הבעלים |
| `plan.html?id=` | המסלול שנבחר, עריכה ברמת יום ושמירה | הבעלים |
| `trip.html?id=` | הטיול השמור, שהוא גם מסך הסיכום: המסלול לפי ימים ומתג שיתוף, ומתחתם קטעים לטיסות, מלונות והערות. הבעלים מזינה ועורכת את הטיסות, המלונות וההערות. **אם יש session הוא במצב בעלים. אם אין, הוא במצב צפייה בלבד** | הבעלים וצופים |

**כללי ממשק**
- בכל דף: `<html lang="en" dir="ltr">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, גופן Inter. עיצוב מותאם קודם ל-375px, ובשפת CSS משתמשים במאפיינים לוגיים (`margin-inline-start` ולא `margin-left`).
- כפתור שמפעיל קריאה ל-AI מושבת בזמן הקריאה, עם חיווי המתנה, כדי למנוע שליחה כפולה.
- תווית סיכון מוצגת עם מילה ואייקון, לא בצבע בלבד.
- **נייד קודם.** עמודה אחת, טקסט בגודל 16px לפחות, וכל כפתור וקישור לחיץ בגובה של 44px לפחות, עם רווח ביניהם.
- כפתורים מציגים תמיד טקסט. אייקון משמש רק כתוספת לטקסט, אף פעם לא במקומו.
- ימים במסלול מוצגים ככרטיסים מתקפלים (`<details>`), והיום הראשון פתוח. כך המסך לא עמוס.
- פעולות העריכה של יום ("Replace whole day", "Replace activity") הן כפתורי טקסט בתוך כרטיס היום, לא שורת אייקונים צפופה.
- במסך הטיול כל חלק (מסלול, טיסות, מלונות, הערות) הוא קטע נפרד אחד מתחת לשני. הטיסות, המלונות וההערות מוצגים כקטעים מתקפלים (`<details>`).
- בכל מסך שמציג פעילויות מוצגת שורת הערה קבועה: "Prices, hours and availability are estimates. Please check the official website."
- כתובות URL בהערות הופכות לקישור רק אם הן מתחילות ב-`https://`, עם `rel="noopener noreferrer"`.
- בלי `localStorage` של האפליקציה. הנתונים נשמרים ב-Supabase. הספרייה `supabase-js` שומרת את ה-session שלה בעצמה, וזה מותר.

**לוגיקה בצד הלקוח (בקוד, לא במודל)**
- בחירת הטיול הבולט: טיול שהיום בין תאריכיו. אם אין, הקרוב ביותר שעוד לא התחיל. אם אין, האחרון שהסתיים.
- בדיקות הטופס (F3): תאריך סיום אחרי תאריך התחלה; יעד אחד לפחות (עד 2, עודכן 02.11.2026); אם יש ילדים, גיל 0–17 לכל ילד; `flex_days` בין 0 ל-14.
- טיול ארוך מ-10 ימים: לפני השליחה ובזמן ההמתנה מוצגת הודעה: "Long trip: generating routes will take longer, up to a few minutes." זו הודעה בלבד, בלי חסימה.
- הרכבת קישור השיתוף: כתובת `trip.html` עם `?id=`.

### 3.2 לוגיקה (Logic)
שני מקומות בלבד:

**א. הפונקציה `api/ask.js` ב-Vercel.** הלוגיקה היחידה שדורשת סוד (מפתח Gemini). פירוט בסעיפים 6 ו-7.

**ב. תהליך n8n יומי.** התזכורת. פירוט בסעיף 7.3.

### 3.3 נתונים (Data)
Supabase: טבלה אחת, `trips`, הרשאות RLS, ו-Auth. פירוט בסעיפים 4 ו-5.

---

## 4. מבנה הנתונים

טבלה אחת, כמו שמותר בסטאק (עד שלוש). שמות באנגלית באותיות קטנות עם קו תחתון, והתוכן באנגלית. כל טיול הוא שורה אחת. רשימות ששייכות לטיול נשמרות כעמודות JSON באותה שורה.

### 4.1 `supabase/schema.sql`
(נכתב מחדש 10.12.2026, Milestone 2 של הבקאנד. הקובץ עצמו הוא המקור, וכאן הסיכום.)

**`trips`**: שורה לכל טיול, של משתמש אחד.
| עמודות | הערה |
|---|---|
| `id` (`uuid`), `user_id` (ברירת מחדל `auth.uid()`), `status` (`draft`/`saved`), `created_at` | `user_id` במקום `owner_id` |
| `destinations`, `start_date`, `end_date`, `flex_days`, `has_children`, `children_ages`, `budget_tier`, `trip_type` | הטופס |
| `routes` (מערך של 3), `selected_route` (0–2), `plan` | פלט ה-AI והמסלול שנבחר (4.3, 11.2) |
| `pending`, `avoid` (`jsonb`) | העריכה (11.3, 11.4). נשמרים בטבלה, והצופה לא מקבל אותם (5.3) |
| `flights`, `hotels`, `notes` | בדיקות 11.6 כאילוצי `check` |
| `is_shared`, `reminder_sent_at` | `reminder_sent_at` שמור לתזכורת אחרי ה-MVP |

**אילוצים:** `end_date > start_date`. `has_children` תואם ל-`children_ages` (גילים 0–17). טיול משותף חייב להיות `saved`. `plan` רק עם `selected_route`. בדיקות הטיסות, המלונות והיעדים הן פונקציות בסכמה `private` (לא חשופה ב-API):
- **טיסה:** כל כיוון רשות. כיוון שמולא חייב תאריך תקין. שעות `HH:MM`, קוד שדה תעופה 1–4 אותיות גדולות, מספר טיסה עד 10 תווים. החזור לא לפני ההלוך.
- **מלון:** שם 1–80 תווים, עיר 1–80 (או בלי עיר במלון ישן), תאריכים תקינים, צ'ק-אאוט אחרי צ'ק-אין.
- **הערות:** עד 2,000 תווים. טקסט ריק אסור, ונשמר כ-`null`.

**טבלאות השרת** (רק `service_role`):
- `trips_cache`: `destinations` (`text[]`), `days`, `month`, `budget_tier`, `trip_type`, `youngest_age` (`null` = בלי ילדים), `result` (3 מסלולים), `created_at`. מפתח ייחודי על שדות ההתאמה עם `nulls not distinct`.
- `place_images`: `place_key` (מפתח), `image_url`, `source` (`wikipedia`/`pexels`/`default`), `credit`, `created_at`.
- `ai_usage`: `user_id`, `day` (UTC), `count`. הפונקציה `use_ai_call(user, limit)` מעלה את המונה ובודקת את המגבלה בפעולה אחת, ומחזירה `false` כשהמגבלה הושגה.

**הערות**
- מספר הימים בטיול הוא `end_date - start_date + 1`, כולל שני הקצוות.
- `flex_days` נשלח למודל כהקשר בלבד. הוא לא משנה את מספר הימים.
- טיוטות (`draft`) לא מוצגות ברשימה.

### 4.2 `supabase/seed.sql`
נוצר מ-`buildSeed()` ב-`js/data.js` (אותם 6 טיולים כמו בפרונט), עם תאריכים קבועים ליום היצירה (10.12.2026):
- 2 טיולים שמורים שהסתיימו
- 1 טיול שמור שמתרחש בזמן היצירה
- 1 טיול שמור עתידי, משותף, עם טיסות, מלונות והערות
- 1 טיול שמור עתידי בלי טיסות
- 1 טיוטה עם `routes` מלא של 3 מסלולים

`user_id` הוא החשבון הראשון ב-`auth.users`, החשבון של בעלת הפרויקט. מזהי הטיולים קבועים, והרצה חוזרת מחליפה רק אותם. מריצים ב-SQL Editor של Supabase.

### 4.3 צורות ה-JSON

**מסלול (Route).** אלמנט ב-`routes`, וגם התוכן של `plan`:
```json
{
  "title": "Athens with kids, relaxed pace",
  "summary": "Four days in and around Athens, with short activities and a midday rest.",
  "days": [
    {
      "day_number": 1,
      "date": "2026-12-20",
      "drive_hours": 1.5,
      "activities": [
        {
          "name": "Acropolis Archaeological Park",
          "reason": "Suitable for ages 4 and up, a short walk, and open views.",
          "risk_label": "none",
          "min_age": 4,
          "notes": "Estimated entry price 20–30 EUR. Please check the official website."
        }
      ]
    }
  ]
}
```

| שדה | סוג | הערה |
|---|---|---|
| `title`, `summary` | string | נדרשים להשוואה בין 3 המסלולים |
| `days[].day_number` | int | מתחיל ב-1. **מקור: המודל** |
| `days[].date` | string (YYYY-MM-DD) | **מקור: הקוד**, לא המודל |
| `days[].drive_hours` | number | הערכת המודל. הקוד בודק אותה מול המגבלה |
| `activities[].name`, `reason` | string | `reason` הוא ה"נימוק" |
| `activities[].risk_label` | enum | `none`, `extreme_sport`, `deep_water`, `rough_terrain`, `other`. התווית באנגלית נקבעת בצד הלקוח (הנחה 4) |
| `activities[].min_age` | int 0–18 | הגיל המינימלי המתאים. 0 = מתאים לכולם |
| `activities[].notes` | string, רשות | טווח מחירים, קישור לאתר הרשמי, או אזהרה |

מגבלות גודל שהקוד בודק: `title` עד 60 תווים, `summary` עד 250, `name` עד 100, `reason` ו-`notes` עד 300, ועד 6 פעילויות ביום.

**טיסות (`flights`).** כל הפרטים הם **הנחה**, כי ה-PRD לא מפרט שדות:
```json
{
  "outbound": { "date": "2026-12-20", "time": "07:45", "arrival_time": "10:20", "from": "TLV", "to": "ATH", "flight_number": "A3 123" },
  "return":   { "date": "2026-12-27", "time": "19:10", "arrival_time": "21:15", "from": "ATH", "to": "TLV", "flight_number": "A3 124" }
}
```
רק `date` חובה בכל כיוון שהוזן, וכל כיוון הוא רשות (`null` כשלא הוזן). `time` היא שעת ההמראה ו-`arrival_time` שעת הנחיתה (נוסף 04.11.2026), שתיהן `HH:MM` ורשות. נחיתה בשעה מוקדמת משעת ההמראה מוצגת עם "(+1)". התזכורת משתמשת ב-`outbound.date`.

**מלונות (`hotels`).** מערך של `{ "name": "...", "city": "...", "check_in": "YYYY-MM-DD", "check_out": "YYYY-MM-DD" }`. `city` נוסף ב-10.12.2026 (PRD F18): עד 80 תווים, חובה במלון חדש; מלונות ישנים בלי עיר נשארים תקינים.

---

## 5. התחברות והרשאות
(נכתב מחדש 09.12.2026, Milestone 1 של הבקאנד.)

### 5.1 התחברות
- **Supabase Auth עם מייל וסיסמה** (PRD, F14). כל אחד יכול להירשם. כל משתמש רואה רק את הטיולים שלו (RLS, Milestone 2).
- **הלקוח:** `supabase-js` v2 נטען מ-jsDelivr כמודול ESM, **בגרסה מדויקת** (למשל `@supabase/supabase-js@2.x.y/+esm`), בלי כלי בנייה. הלקוח נוצר פעם אחת ב-`js/supabase.js` מתוך `js/config.js`, ורק `js/data.js` משתמש בו (11.1).
- **זרימה (flowType):** `implicit`, ברירת המחדל של `supabase-js` בדפדפן. כך קישור אישור או איפוס עובד גם כשפותחים אותו במכשיר או בדפדפן אחר מזה שבו נרשמו. ב-PKCE הקישור עובד רק באותו דפדפן.
- **הגדרות בדשבורד** (Authentication → Sign In / Providers, ו-URL Configuration):
  - Email provider פעיל, "Allow new users to sign up" פעיל, "Confirm email" פעיל.
  - אורך סיסמה מינימלי: 8. הממשק בודק את אותו מספר לפני השליחה.
  - Site URL: כתובת ה-Production ב-Vercel. Redirect URLs: `https://<project>.vercel.app/**` ו-`http://localhost:3000/**` (לבדיקה עם `vercel dev`).
- **הרשמה:** `signUp({ email, password, options: { emailRedirectTo: <origin>/index.html } })`. עם אישור מייל פעיל, Supabase לא מחזיר session עד האישור. הרשמה עם מייל שכבר קיים מחזירה תשובה שנראית כמו הצלחה ולא שולחת מייל, ולכן המסך מציג תמיד "Check your email".
- **אישור מייל:** הקישור פותח את `index.html`, ו-`supabase-js` יוצר את ה-session מהכתובת בעצמו (`detectSessionInUrl`).
- **כניסה:** `signInWithPassword`. השגיאה `invalid_credentials` מוצגת כ-"Email or password is incorrect.". `email_not_confirmed` מציגה את הבקשה לאשר, ו-"Send the link again" קורא ל-`resend({ type: 'signup', email })`.
- **שכחתי סיסמה:** `resetPasswordForEmail(email, { redirectTo: <origin>/reset-password.html })`. הדף `reset-password.html` מחכה לאירוע `PASSWORD_RECOVERY` (או ל-session שנוצר מהקישור) ואז מאפשר `updateUser({ password })`. בלי session תקין מוצג "This link has expired or was already used.".
- **יציאה:** `signOut()` ומעבר ל-`login.html` עם `location.replace`.
- **הגנת דפים:** בכל דף של בעלים `requireOwner()` בודק `getSession()` ומעביר ל-`login.html` עם `location.replace` אם אין session. בנוסף, באירוע `pageshow` עם `persisted` (דף שחזר מה-bfcache אחרי "חזרה") הבדיקה רצה שוב, וגם ב-`onAuthStateChange` עם `SIGNED_OUT` (יציאה בלשונית אחרת). כך "חזרה" אחרי יציאה לא מציגה מידע. `trip.html` לצופה נשאר פתוח בלי כניסה (5.3).
- **`<origin>`** הוא `location.origin`, כך שאותו קוד עובד ב-Vercel וב-`vercel dev`.
- **שגיאות:** הודעות גולמיות של Supabase לא מוצגות. `data.js` ממפה קודי שגיאה (`error.code`, ו-`status` 429 ליותר מדי ניסיונות) להודעות הקבועות מה-PRD, וכל השאר ל-"Something went wrong. Please try again.".
- **מגבלת מיילים:** בשירות המייל המובנה של Supabase מותרים מעט מיילים בשעה (נבדק בדשבורד, Authentication → Rate Limits, ב-Milestone 1). אם זה נמוך מדי להרשמה ולאיפוס, מחברים SMTP משלנו (Authentication → Emails → SMTP Settings). פרטי ה-SMTP נשמרים רק בדשבורד של Supabase.
- כניסה מכמה מכשירים עם אותו משתמש עובדת מהקופסה. ה-session נשמר ב-`localStorage` של הדפדפן ומתחדש לבד.

### 5.2 תפקידים

| תפקיד | איך מזוהה | מה מותר |
|---|---|---|
| **בעלים (מתכננת)** | session של Supabase | הכול בטיולים שלה בלבד: יצירה, עריכה, שמירה, שיתוף, קריאה ל-`api/generate-trip.js` עד המגבלה היומית |
| **צופה** | בלי session (או מחובר כמשתמש אחר), עם קישור | קריאת טיול שסומן `is_shared = true`, לפי מזהה בלבד, בלי עריכה |

### 5.3 הרשאות
ההרשאות נאכפות ב-RLS ובהרשאות הטבלה (נבנה ונבדק ב-Milestone 2), לא בקוד הלקוח.
- **`trips`:** מדיניות לבעלים בלבד (`user_id = auth.uid()`) לקריאה, יצירה, עדכון ומחיקה. ל-`anon` אין שום הרשאה על הטבלה.
- **צפייה בטיול משותף:** דרך הפונקציה `get_shared_trip(trip_id)` (`security definer`), שפתוחה ל-`anon` ול-`authenticated`. היא מחזירה טיול אחד רק אם הוא `is_shared` ו-`saved`, אחרת `null`. כך אי אפשר לשלוף רשימה של כל הטיולים המשותפים, כמו שהיה אפשר עם מדיניות קריאה ציבורית (התכנון המקורי, שהוחלף ב-10.12.2026).
- **מה הצופה מקבל:** הכול חוץ מ-`user_id`, `pending`, `avoid`, `routes` ו-`reminder_sent_at`. כלומר גם `flights`, `hotels` ו-`notes`. ליד מתג השיתוף מופיעה אזהרה: "Anyone with the link will see all trip details, including flights, hotels and notes."
- צופה שפותח קישור לטיול לא משותף מקבל `null`, ו-`trip.html` מציג "This trip is not available." מזהה הטיול הוא `uuid`, ולכן אי אפשר לנחש אותו.
- ביטול שיתוף (`is_shared = false`) חוסם את הקישור מיד.
- **`trips_cache`, `place_images`, `ai_usage` ו-`use_ai_call`:** RLS בלי שום מדיניות, ובלי GRANT ל-`anon` ול-`authenticated`. רק הפונקציה בשרת ניגשת אליהן, עם `service_role`.

---

## 6. שכבת ה-AI
> **עדכון 09.12.2026:** הספק הוא **Anthropic, Claude Haiku** (`claude-haiku-5-5`, מהמשתנה `ANTHROPIC_MODEL`), והפונקציה היא `api/generate-trip.js`. לפני המודל נבדק המטמון `trips_cache`, ואחרי המודל נשלפות תמונות (`place_images` ← Wikipedia ← Pexels ← ברירת מחדל). הסעיף נכתב מחדש ב-Milestone 4, אחרי בדיקת התיעוד העדכני של Anthropic. עד אז: כל אזכור של Gemini למטה מתייחס ל-Anthropic, וכל אזכור של `api/ask.js` ל-`api/generate-trip.js`.

### 6.1 נתיב הקריאה
```
דפדפן ──(JWT)──▶ api/generate-trip.js ──(מפתח Anthropic)──▶ Claude Haiku
                       │
                       └─ אימות JWT ──▶ Supabase Auth
```
הדפדפן פונה רק לפונקציה. מפתח Anthropic נמצא רק במשתני הסביבה של הפונקציה.

### 6.2 מה נשלח ומה חוזר

**בקשה** (`POST`, `Content-Type: application/json`, `Authorization: Bearer <access_token>`):

| `action` | גוף הבקשה | מה חוזר ב-`data` |
|---|---|---|
| `generate` | `{ trip }` | `{ routes: [Route, Route, Route] }` |
| `replace_day` | `{ trip, day_number, prev_day, next_day, avoid }` | `{ day }` |
| `replace_activity` | `{ trip, day, activity_index, prev_day, next_day, avoid }` | `{ activity }` |

- `trip` = `{ destinations, start_date, end_date, flex_days, has_children, children_ages, budget_tier, trip_type }`.
- `prev_day` ו-`next_day`: היום שלפני והיום שאחרי, או `null` בקצוות. הם **הקשר נעול**: המודל לא משנה אותם ולא סותר אותם.
- `avoid`: שמות פעילויות שכבר קיימות במסלול, כדי שההחלפה לא תחזור עליהן.
- "Replace activity" מחזיר פעילות אחת. לחיצה נוספת מחזירה אחרת (בזכות `avoid`).

**תשובה:** תמיד JSON.
```json
{ "ok": true,  "data": { } }
{ "ok": false, "error": { "code": "model_failed", "message": "..." } }
```

| `code` | סטטוס HTTP | מתי |
|---|---|---|
| `unauthorized` | 401 | אין JWT, או שהוא לא תקין |
| `forbidden_origin` | 403 | כותרת `Origin` לא תואמת |
| `bad_request` | 400 | `action` לא מוכר, או שדה חסר או לא תקין |
| `too_large` | 413 | גוף הבקשה מעל 30KB |
| `model_failed` | 502 | Gemini לא ענה, או החזיר שגיאה, גם אחרי ניסיון חוזר |
| `invalid_output` | 502 | הפלט לא עבר את הבדיקה, גם אחרי ניסיון חוזר |
| `internal` | 500 | כל תקלה אחרת |

`message` הוא טקסט גנרי. הפונקציה לא מחזירה לעולם את המפתח או הודעת שגיאה גולמית של הספק, וגם לא רושמת אותם בלוג.

הלקוח מתרגם כל שגיאת `model_failed` או `invalid_output` להודעה: **"We couldn't create a route. Please try again."** עם כפתור "Try again". נתוני הטופס נשארים במקומם, כי השורה נוצרת רק אחרי הצלחה.

### 6.3 הסכמה (JSON Schema) שנשלחת ל-Gemini
הסכמה היא של `Route` (סעיף 4.3), ועטופה לפי ה-action:
- `generate`: אובייקט עם `routes`, מערך של בדיוק 3.
- `replace_day`: אובייקט עם `day`.
- `replace_activity`: אובייקט עם `activity`.

כללים: סכמה שטוחה וקטנה, בלי `$ref` ובלי `oneOf`, כי Gemini תומך רק בתת-קבוצה של JSON Schema. `risk_label` הוא enum שכולל `none`, ולא `null`.

**ארבעת שדות המבנה והשניים של האכיפה** (החלטה 6): `title`, `summary`, `name`, `day_number`, וגם `drive_hours` ו-`min_age`. הם אינם בחמשת השדות שבעשרת ההיבטים.

### 6.4 סדר הפעולות בפונקציה
1. **CORS.** עונה ל-`OPTIONS`. אם יש `Origin` והוא שונה מ-`ALLOWED_ORIGIN`, מחזיר 403.
2. **אימות.** שולח את ה-JWT ל-Supabase Auth (`GET {SUPABASE_URL}/auth/v1/user`, עם הכותרות `Authorization` ו-`apikey` של המפתח הציבורי). בלי תשובה תקינה: 401. כל קריאה ל-Gemini מתרחשת רק אחרי אימות.
3. **גודל וקלט.** מוודא שגוף הבקשה עד 30KB, ושהשדות בטווחים (סעיף 3.1). רשימת היעדים: עד 2 (עודכן 02.11.2026), כל אחד עד 80 תווים, בסך הכול עד 2,000 תווים.
4. **חישוב אילוצים בקוד:**
   - `days_count` = `end_date − start_date + 1`, ורשימת התאריכים
   - `youngest_age` = הגיל הנמוך ביותר, אם יש ילדים
   - `max_drive_hours` = **3** אם יש ילד מתחת לגיל 6, אחרת **4**
5. **קריאה ל-Gemini** (סעיף 6.5).
6. **בדיקת הפלט** (סעיף 6.6).
7. **ניסיון חוזר אחד, בשקט,** אם הקריאה נכשלה או שהפלט לא עבר בדיקה (בכל אחד מהשלבים 5–6).
8. **הוספת התאריכים** לכל יום, וחזרה עם `ok: true`.

### 6.5 הקריאה ל-Gemini
- `fetch` ישיר, בלי ספרייה.
- לפי התיעוד של Gemini (נבדק ב-13.10.2026): `POST https://generativelanguage.googleapis.com/v1beta/interactions`, עם הכותרת `x-goog-api-key`. הגוף כולל `model`, `input`, `system_instruction`, ו-`response_format: { type: "text", mime_type: "application/json", schema }`.
- שם המודל מגיע מהמשתנה `GEMINI_MODEL` (ברירת מחדל: `gemini-3.8-flash`).
- הוראות המערכת נמצאות ב-`lib/prompt.js`. כל הפלט באנגלית: הטקסטים (כותרת, תקציר, שמות פעילויות, נימוק והערות), שמות השדות וערכי ה-enum. ההוראה לכתוב באנגלית כתובה במפורש בהוראות המערכת.
- timeout של 100 שניות לכל ניסיון (`AbortSignal.timeout`). שני ניסיונות הם לכל היותר 200 שניות, מתחת למקסימום של 300 שניות לפונקציה בתוכנית Hobby של Vercel. הדפדפן מחכה עד 240 שניות.
- **דברים שמי שבונה חייב לאמת מול התיעוד העדכני לפני שכותב קוד:** באיזה שדה בתשובה נמצא הטקסט שהמודל יצר (ה-SDK חושף אותו כ-`output_text`), והערכים המותרים ל-`generation_config.thinking_level` ו-`temperature`.
- אם התיעוד של ה-endpoint השתנה, יש להשתמש ב-endpoint המעודכן. הדרישה לא משתנה: JSON לפי סכמה.

### 6.6 מה הקוד בודק בפלט
הבדיקה כתובה ידנית ב-`lib/validate.js`. כל כשל גורם לניסיון חוזר:

| בדיקה | למה |
|---|---|
| ה-JSON תקין ותואם לסכמה: סוגים, שדות חובה, enum, מגבלות אורך | הדרישה המקורית: אימות לפני הצגה |
| `generate`: בדיוק 3 מסלולים | F5 |
| בכל מסלול: מספר הימים שווה ל-`days_count`, ו-`day_number` רציף מ-1 | "מספר הימים תואם בדיוק לתאריכים" |
| בכל יום: `drive_hours ≤ max_drive_hours` | Safety & Fit |
| אם יש ילדים: לכל פעילות `min_age ≤ youngest_age` | Safety & Fit, סינון לפי הילד הצעיר |
| בכל יום 1–6 פעילויות, ולכל פעילות `reason` לא ריק | הנימוק הוא חלק מהערך |

### 6.7 איזה כלל נאכף איפה

| כלל (מ-F6) | פרומפט | קוד | ממשק |
|---|---|---|---|
| הערה לבדוק באתר הרשמי | קישור ב-`notes` כשאפשר | | **שורה קבועה בכל מסך** |
| מחירים רק כטווח משוער | כן | | השורה הקבועה |
| שעות פתיחה רק עם ציון שיש לאמת | כן | | השורה הקבועה |
| סינון לפי הילד הצעיר | כן | **`min_age`** | |
| מגבלת שעות נסיעה | כן | **`drive_hours`** | |
| תווית סיכון | כן | `risk_label` חובה | מילה ואייקון |
| דרגת תקציב | **כן** (הדרגה מועברת למודל) | | |
| עונתיות | **כן** (התאריכים מועברים למודל) | | |
| מספר ימים מדויק | מועבר כנתון | **נאכף** | |

### 6.8 אילוצי הסטאק על שכבת ה-AI
- בשכבה החינמית של Gemini התוכן משמש את גוגל לשיפור מוצריה, ולכן נשלחים אליה רק נתוני דמה.
- קובץ `ai-tests.md` בשורש הריפו: לפחות 10 קלטי דמה, התוצאה הצפויה לכל אחד, ואחוז ההצלחה.

---

## 7. אינטגרציות, APIs ואוטומציות

| אינטגרציה | מי קורא למי | איך |
|---|---|---|
| Supabase (נתונים והתחברות) | הדפדפן | `supabase-js` עם המפתח הציבורי, מוגן ב-RLS |
| `api/ask.js` | הדפדפן | `fetch` עם `Authorization: Bearer` |
| Supabase Auth | הפונקציה | אימות ה-JWT בלבד |
| Gemini | הפונקציה | `fetch` עם המפתח הסודי |
| Supabase | n8n | `service_role` ב-Credentials של n8n |
| Gmail | n8n | OAuth של החשבון של הבעלים ב-Credentials של n8n |
| Google Fonts ו-jsDelivr | הדפדפן | טעינה מ-CDN, בלי מפתח |

אין מפות, תשלומים, אחסון קבצים או שירות דיוור, כי אף דרישה לא צריכה אותם.

**אין אוטומציות ידניות ב-MVP.** רענון המלצות מכוסה בעריכת יום (F9), וייצוא או שיתוף מכוסים בקישור הצפייה (F11). האוטומציה היחידה היא התזכורת המתוזמנת (סעיף 7.3).

### 7.1 CORS
הפונקציה עונה עם `Access-Control-Allow-Origin: <ALLOWED_ORIGIN>` (בדיוק כתובת האתר ב-Vercel, למשל `https://<project>.vercel.app`, בלי נתיב. אם הדפים והפונקציה באותו דומיין, הדפדפן לא שולח בקשת CORS, והבדיקה נשארת כהגנה), `Vary: Origin`, `Access-Control-Allow-Headers: Authorization, Content-Type`, ו-`Access-Control-Allow-Methods: POST, OPTIONS`. הכותרת `Authorization` גורמת לדפדפן לשלוח בקשת `OPTIONS` מקדימה, ולכן היא חייבת לקבל תשובה.

### 7.2 צורת הפונקציה
בפרויקט בלי framework, Vercel יוצרת פונקציה מכל קובץ בתיקיית `api/` שבשורש. לכן `api/ask.js` הוא הקובץ היחיד שם, ושאר הקוד יושב ב-`lib/`:
```js
// api/ask.js
export default {
  async fetch(request) { /* מטפל ב-OPTIONS וב-POST */ }
};
```
`package.json` בשורש כולל `"type": "module"`. הפונקציה מגיבה תמיד ב-JSON.

### 7.3 תזכורת לפני הטיול (n8n)
תהליך אחד שרץ פעם ביום, בשעה 08:00 לפי שעון ישראל (`Asia/Jerusalem` בהגדרות ה-workflow).

```
Schedule Trigger ─▶ Supabase: Get all rows ─▶ Code ─▶ IF (יש מה לשלוח) ─▶ Gmail: Send ─▶ Supabase: Update a row
```

1. **Get all rows** מטבלת `trips`. ה-node משתמש ב-`service_role`, ולכן הוא עוקף את RLS.
2. **Code.** מסנן ומחשב בקוד, גם אם ה-node יודע לסנן:
   - רק `status = 'saved'` ו-`reminder_sent_at` ריק
   - `reference_date` = `flights.outbound.date`, ואם אין, `start_date`
   - שולח כש-`today >= reference_date − 7 ימים` **וגם** `today <= reference_date`
3. **Gmail: Send** מחשבון ה-Gmail של הבעלים. ב-MVP לכתובת בדיקה. התוכן גנרי בלבד, באנגלית, למשל: "Your trip is coming up. This is a good time to check that your documents and gear are ready." בלי פרטי הטיול.
4. **Update a row:** קובע `reminder_sent_at = now()`, כך שהתזכורת נשלחת פעם אחת לטיול.

**למה `>=` ולא שוויון:** אם ההרצה של יום מסוים הוחמצה, התזכורת עדיין תישלח ביום הבא. טיול שנוצר פחות משבוע לפני היציאה יקבל תזכורת בהרצה הקרובה.

---

## 8. מפתחות וסודות
(נכתב מחדש 09.12.2026.) המשתמשת יוצרת כל מפתח ושומרת אותו בעצמה. Claude לא מבקש, לא כותב ולא קורא מפתח.

| משתנה | איפה יושב | מגיע לדפדפן? |
|---|---|---|
| `ANTHROPIC_API_KEY` | Environment Variables ב-Vercel, ו-`.env.local` לבדיקה במחשב | **אסור, בשום מצב** |
| `ANTHROPIC_MODEL` | Vercel (לא סוד). ערך: `claude-haiku-5-5` | לא |
| `PEXELS_API_KEY` | Vercel, ו-`.env.local` | **אסור** |
| `SUPABASE_URL` | Vercel, ובנוסף ב-`js/config.js` | **כן. מותר** |
| המפתח הציבורי של Supabase (anon / publishable) | `js/config.js` | **כן. מותר.** מוגן ב-RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **רק** Environment Variables ב-Vercel. לא ב-`.env.local`, לא בקובץ ולא בצ'אט | **אסור. עוקף את RLS** |
| `AI_DAILY_LIMIT` | Vercel (לא סוד). ערך: `50` | לא |
| סיסמאות המשתמשים | Supabase Auth בלבד (מוצפנות) | לא נשמרות באפליקציה |
| פרטי SMTP (אם יידרש) | הגדרות Auth בדשבורד של Supabase בלבד | לא |

**מה אסור שיגיע לדפדפן:** מפתחות Anthropic ו-Pexels; מפתח `service_role`; הודעת שגיאה גולמית של Anthropic, Pexels או Supabase.

**כללים**
- הריפו ציבורי. אין סוד בקוד, ב-`config.js` או בקובץ הגדרות. `.env.example` מכיל רק שמות משתנים.
- `.gitignore` מתעלם מ-`.env`, `.env.*` (חוץ מ-`.env.example`) ו-`.vercel/`.
- אחרי כל שינוי במשתנה סביבה ב-Vercel צריך Redeploy.
- מפתח שדלף (בצ'אט, ב-commit): מבטלים אצל הספק, יוצרים חדש ומעדכנים ב-Vercel.

---

## 9. מבנה התיקיות

ריפו אחד, ענף `main`. Vercel מגיש את תיקיית השורש כאתר סטטי, ואת `api/` כפונקציות (עודכן 09.12.2026). המבנה למטה הוא התכנון המקורי; בפועל הפרונט נבנה עם `js/data.js` כשכבת נתונים אחת (11.1), ונוספו `reset-password.html` (סיסמה חדשה) ו-`js/supabase.js` (יצירת הלקוח).

```
/
├── index.html                  רשימת טיולים
├── login.html                  כניסה
├── create.html                 יצירת טיול
├── compare.html                השוואת 3 מסלולים
├── plan.html                   מסלול מפורט, עריכה ושמירה
├── trip.html                   טיול שמור וסיכום: מסלול, שיתוף, טיסות, מלונות והערות
├── css/
│   └── style.css               LTR באנגלית, מובייל-קודם, ונגישות
├── js/
│   ├── config.js               SUPABASE_URL והמפתח הציבורי בלבד
│   ├── supabase.js             יוצר את הלקוח: window.supabase.createClient(...)
│   ├── auth.js                 signIn, requireOwner
│   ├── api.js                  askAI(action, payload): שולח JWT, timeout, מיפוי שגיאות
│   ├── trips.js                קריאה, יצירת טיוטה, עדכון, שמירה, שיתוף
│   ├── dates.js                ספירת ימים, בחירת הטיול הבולט
│   ├── render.js               הצגת מסלול, יום ופעילות (textContent בלבד)
│   └── pages/
│       ├── index.js  login.js  create.js
│       └── compare.js  plan.js  trip.js
├── api/
│   └── ask.js                  הפונקציה היחידה ב-Vercel
├── lib/                        קוד משותף לפונקציה (מחוץ ל-api/ בכוונה)
│   ├── http.js                 CORS, תשובות JSON, מיפוי שגיאות
│   ├── auth.js                 אימות JWT מול Supabase Auth
│   ├── constraints.js          ימים, תאריכים, גיל צעיר, מגבלת נסיעה
│   ├── prompt.js               הוראות המערכת ובניית הקלט למודל
│   ├── schema.js               סכמות JSON לכל action
│   ├── gemini.js               הקריאה ל-Gemini, timeout ושליפת הטקסט
│   └── validate.js             בדיקת הפלט
├── supabase/
│   ├── schema.sql              הטבלה, RLS ו-GRANT
│   └── seed.sql                נתוני דוגמה
├── n8n/
│   └── reminder-workflow.json  ייצוא של התהליך. ללא Credentials
├── ai-tests.md                 10 קלטי דמה לפחות, תוצאה צפויה ואחוז הצלחה
└── package.json                { "type": "module" }
```

---

## 10. מיפוי דרישות לרכיבים

| דרישות ב-PRD | הרכיב |
|---|---|
| F1, F2, F7, F8, F20 | `index.html`, `trip.html` (גם F2 וגם F20), `compare.html`, `plan.html`, `render.js`, `dates.js` |
| F3 | `create.html`, בדיקות ב-`create.js` |
| F4, F5, F6, F9 | `api/ask.js` ו-`lib/*` |
| F10, F13, F17, F18, F19 | `trips.js`, הטבלה `trips` |
| F11 | עמודה `is_shared`, מדיניות `public read shared`, `trip.html` |
| F12 | תהליך n8n, עמודה `reminder_sent_at` |
| F14 | `login.html`, `auth.js`, Supabase Auth |
| F15 | `css/style.css`, ושדות HTML עם תוויות |
| F16 | `ai-tests.md` |

---

## 11. החלטות מבניית הפרונט (02–04.11.2026)
הפרונט נבנה קודם, על נתוני דמה, לפי `spec/plans/roadmap.md` ו-`spec/plans/milestone-1.md` עד `milestone-5.md`. הסעיף הזה אוסף את מה שהוחלט שם ומשפיע על הבקאנד, כדי שהמעבר ל-Supabase ול-`api/ask.js` לא ישנה את ההתנהגות שאושרה.

### 11.1 שכבת נתונים אחת: `js/data.js`
כל המסכים מדברים רק עם `js/data.js`. בשלב הבקאנד מחליפים את גוף הפונקציות, בלי לגעת במסכים. היום הם שומרים ב-`localStorage`, כחריגה זמנית שתוסר.

| פונקציה ב-`data.js` | בבקאנד |
|---|---|
| `getTrips`, `getTrip`, `saveTrip` | `select` / `upsert` על `trips` |
| `getTripForViewing(id)` → `{ trip, mode }` | לבעלים: `select` על `trips`. לצופה: `rpc('get_shared_trip')` (5.3) |
| `generateRoutes(input)` | `api/ask.js`, `action: generate`, ואחריו `insert` של טיוטה |
| `selectRoute`, `saveAsTrip` | `update` על `trips` (`selected_route`, `plan`, `status`) |
| `getAlternatives(id, day)` | `api/ask.js`, `action: replace_activity` |
| `replaceActivity`, `replaceDay` | `replaceDay` קורא ל-`api/ask.js`, `action: replace_day`. שתיהן שומרות שינוי ממתין (11.3) |
| `commitChange`, `discardChange` | `update` על `trips` |
| `saveFlights`, `removeFlights`, `saveHotel`, `removeHotel`, `saveNotes` | `update` של העמודה המתאימה בלבד |
| `setShared(id, on)` | `update` של `is_shared` בלבד |
| `sendSignInLink`, `completeSignIn` | **נמחקות** (09.12.2026). במקומן: `signIn`, `signUp`, `resendConfirmation`, `sendPasswordReset`, `onPasswordRecovery`, `updatePassword` (Supabase Auth, 5.1) |
| `getSession`, `requireOwner`, `signOut` | Supabase Auth (5.1), כולל בדיקה חוזרת אחרי "חזרה" בדפדפן |
| `searchDestinations` | היום רשימה מקומית. בבקאנד אפשר להשאיר כך |
| `resetDemo` | נמחקת |

**כלל:** כל שמירה משנה רק את העמודות שהשתנו, ולא כותבת את השורה כולה מעותק שנמצא בדפדפן. בפרונט נמצא באג: מתג Shared שמר את כל הטיול מעותק ישן, ויכול היה למחוק טיסה שנוספה באותו ביקור.

### 11.2 שדות שנוספו בפרונט (לקבוע בסכמה)
- **במסלול:** `days[].city` (כותרת היום, "Day 1 – Tokyo"), `activities[].start_time` ו-`end_time` (`HH:MM`), `activities[].image`, ו-`cities`, `highlights` ו-`image` ברמת המסלול (מסך ההשוואה). צריך להוסיף אותם ל-JSON Schema שנשלח ל-Gemini (6.3), או לחשב אותם בקוד. התמונות היום הן קבצים מקומיים מ-Wikimedia Commons (`img/CREDITS.md`). למסלולים אמיתיים צריך להחליט מאיפה מגיעה תמונה, ומה מוצג כשאין (היום: אריח חול עם אייקון).
- **בטיסה:** `arrival_time` (4.3).
- **לעריכה:** `pending` (11.3) ו-`avoid` (11.4). **הוחלט (10.12.2026):** עמודות `jsonb` ב-`trips`, והצופה לא מקבל אותן (5.3). `get_shared_trip` מסיר אותם, כמו ש-`getTripForViewing` עושה היום בפרונט.

### 11.3 שינוי אחד בכל פעם, ושמירה מפורשת
- החלפת פעילות או יום מוצגת מיד, מסומנת "Not saved", ונכנסת ל-`plan` רק ב-"Save changes to trip" (או "Keep change" בטיוטה). "Discard change" מבטל אותה.
- כל עוד יש שינוי ממתין, כל פעולת עריכה אחרת נדחית: החלפה נוספת, Save as trip, ועריכת טיסות, מלונות והערות. הדחייה נאכפת גם בשכבת הנתונים (`noPending`), ולא רק בהסתרת כפתורים. בבקאנד אותו כלל צריך להיאכף בקוד שכותב ל-DB.
- טיסות, מלונות והערות נשמרים רק בלחיצה על Save או "Save notes". חלון עם הערות שלא נשמרו לא נסגר.

### 11.4 `avoid` ובחירת חלופות
- `avoid` הוא רשימת שמות של פעילויות שהוצאו מהמסלול, מהוותיקה לחדשה. זו ההרחבה של `avoid` מ-F9: חלופה אף פעם לא תהיה פעילות מהיום עצמו, מהיום שלפני או מהיום שאחרי, או מעל גיל הילד הצעיר.
- כדי שההחלפה לא תיגמר אף פעם, סדר העדיפות הוא: פעילות שלא נמצאת בכלל במסלול, אחר כך פעילות שמופיעה ביום רחוק, ואחר כך פעילות שהוצאה קודם (הוותיקה ביותר קודם). בבקאנד המודל יקבל את `avoid`, והקוד יבדוק את התשובה (`min_age`, ימים סמוכים) כמו ביצירה.

### 11.5 מי עורך מה
| מה | טיוטה עם מסלול נבחר | טיול שמור שעוד לא עבר | טיול שעבר | צופה בקישור |
|---|---|---|---|---|
| החלפת פעילות ויום | כן (Trip Details) | כן (מסך Trip) | לא | לא |
| טיסות, מלונות, הערות | לא (אין להן מקום בטיוטה) | כן | **כן** (החלטה 5ב, מיילסטון 5) | לא, קריאה בלבד |
| מתג Shared | לא | כן | כן | לא |

### 11.6 בדיקות קלט (לממש גם ב-DB או בקוד הכתיבה)
- טיסה: כל כיוון רשות, אבל כיוון שמולא בו שדה כלשהו חייב תאריך. החזור לא לפני ההלוך. קוד שדה תעופה עד 4 תווים (נשמר באותיות גדולות), מספר טיסה עד 10 תווים, ושעות בפורמט `HH:MM`.
- מלון: שם חובה, עד 80 תווים. צ'ק-אין וצ'ק-אאוט חובה, והצ'ק-אאוט אחרי הצ'ק-אין. מותר מחוץ לתאריכי הטיול. הרשימה ממוינת לפי צ'ק-אין.
- הערות: עד 2,000 תווים. טקסט ריק נשמר כ-`null`. רק כתובת שמתחילה ב-`https://` מוצגת כקישור (`rel="noopener noreferrer"`), וכל השאר נכנס ל-DOM עם `textContent`.
- הבדיקות נמצאות היום ב-`flightErrors` וב-`hotelErrors` ב-`data.js`, ומשמשות גם את המסך וגם את שכבת הנתונים.

### 11.7 כניסה מדומה ומצבי הדגמה
- עד Milestone 1 של הבקאנד הכניסה הייתה מדומה, עם כפתור שדימה את הלחיצה על הקישור במייל. מ-Milestone 1 הכניסה אמיתית (5.1) והכפתור הוסר. נתוני הטיולים נשארים בדמה (`localStorage`) עד Milestone 3, ולכן בשלב הזה כל המשתמשים באותו דפדפן רואים את אותם טיולי דמה.
- `?demo=error` ב-`create.html` וב-`plan.html` מדמה כשל של המודל בניסיון הראשון. בבקאנד אפשר להסיר את הפרמטר, או להשאיר אותו לבדיקות.

---

## הנחות
1. ~~**הנחה:** אין כפתור יציאה.~~ בוטל: יש כפתור Sign out ב-My Trips (נוסף בפרונט, ובבקאנד הוא חלק מ-F14).
2. **הנחה:** שדות הטיסות והמלונות הם אלה שבסעיף 4.3. ה-PRD לא מפרט אותם.
3. **הנחה:** טיול מינימלי הוא 2 ימים. אין מקסימום. סף ההודעה על יצירה ארוכה הוא 10 ימים, וכדאי לכוונן אותו לפי מדידה ב-`ai-tests.md`. יעד ה-30 שניות שב-PRD מתאים לטיולים עד סף זה. טיול ארוך מאוד (מעל כשלושה שבועות) עלול להיכשל בגלל גודל הפלט, ואז תוצג הודעת השגיאה הרגילה עם ניסיון חוזר.
4. **הנחה:** `risk_label` מכיל חמישה ערכים, וההצגה באנגלית שלהם נקבעת בצד הלקוח (Extreme sport, Deep water, Rough terrain, Other risk). המילים הן הצעה.
5. **הנחה:** הקריאה היומית של n8n ל-Supabase נחשבת פעילות ומונעת את השהיית הפרויקט בתוכנית החינמית. כדאי לוודא.
6. **הנחה:** `GET /auth/v1/user` של Supabase Auth מתאים לאימות ה-JWT בפונקציה. אם לא, החלופה היא `supabase-js` בתוך הפונקציה עם `auth.getUser(jwt)`, וזו תלות נוספת שתצטרך אישור.
7. **הנחה:** n8n רץ במופע של הקורס, כפי שנקבע ב-`tech-stack.md`, בכפוף לבדיקה מול המרצה.
8. **הנחה:** כל הטקסטים הקבועים בממשק באנגלית, לפי הרשימה ב-`PRD.md` (סעיף 3, "טקסטים קבועים בממשק"). הניסוח האנגלי הוא הצעה.
9. **הנחה:** תאריכים מוצגים בפורמט אנגלי, למשל 20 Dec 2026. בנתונים הם נשארים `YYYY-MM-DD`.
