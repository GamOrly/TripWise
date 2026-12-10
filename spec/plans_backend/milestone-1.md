# Milestone 1 (בקאנד): Vercel ומשתמשים

**סטטוס:** אושר 10.12.2026. פתוחים בהחלטת המשתמשת: SMTP של Gmail (עד שחזור הסיסמה של החשבון; עד אז רק המייל שלה יכול להירשם), ו-Pexels (נדחה ל-Milestone 4).
מבוסס על `roadmap.md` (Milestone 1), ועל העדכונים מאותו יום ב-`PRD.md` (F14), `DESIGN.md` (מסכי הכניסה) ו-`ARCHITECTURE.md` (סעיפים 5 ו-8).

## המטרה
האתר חי ב-Vercel. נרשמים עם מייל וסיסמה, מאשרים במייל, נכנסים, מאפסים סיסמה ויוצאים. שאר המסכים עדיין על נתוני דמה.

## החלטות התכנון
1. **`supabase-js` מ-jsDelivr כמודול ESM, בגרסה מדויקת** (`@supabase/supabase-js@2.120.0/+esm`, הגרסה העדכנית ב-09.12.2026). בלי npm ובלי כלי בנייה.
2. **הלקוח נוצר פעם אחת** ב-`js/supabase.js` מתוך `js/config.js`. רק `js/data.js` מייבא אותו. המסכים ממשיכים לדבר רק עם `data.js`.
3. **זרימה `implicit`** (ברירת המחדל בדפדפן), כדי שקישור האישור או האיפוס יעבוד גם במכשיר אחר.
4. **מסכי הכניסה בדף אחד, `login.html`**, עם כרטיסים מתחלפים: Sign in, Create account, Forgot password, Check your email. **"Set new password" בדף נפרד, `reset-password.html`**, כי הקישור מהמייל נוחת עליו.
5. **סיסמה: 8 תווים לפחות**, גם בהגדרות Supabase וגם בבדיקה בדפדפן. כפתור עין להצגה ולהסתרה.
6. **בלי חשיפת מיילים רשומים:** סיסמה שגויה ומייל לא קיים מציגים אותה הודעה. הרשמה עם מייל קיים ובקשת איפוס מציגות תמיד "Check your email".
7. **"חזרה" אחרי יציאה:** `requireOwner` רץ שוב ב-`pageshow` (דף מה-bfcache) וב-`SIGNED_OUT`, ומעביר ל-`login.html` עם `location.replace`.
8. **נתוני הטיולים נשארים ב-`localStorage` עד Milestone 3.** עד אז, משתמשים שונים באותו דפדפן רואים את אותם טיולי דמה. זה צפוי.
9. **`?demo=error` נשאר** לבדיקות של מסכי השגיאה. הכפתור "Prototype: open the link" נמחק.

## קבצים
| קובץ | מה משתנה |
|---|---|
| `package.json` | חדש: `{ "private": true, "type": "module" }`. בלי תלויות ובלי סקריפט בנייה |
| `.env.example` | שמות המשתנים מ-ARCHITECTURE 8, בלי ערכים |
| `js/config.js` | חדש: `SUPABASE_URL` והמפתח הציבורי בלבד |
| `js/supabase.js` | חדש: `createClient` |
| `js/data.js` | `getSession`, `requireOwner` ו-`signOut` עוברות ל-Supabase. נוספות `signIn`, `signUp`, `resendConfirmation`, `sendPasswordReset`, `onPasswordRecovery` ו-`updatePassword`, עם מיפוי שגיאות להודעות הקבועות. `sendSignInLink` ו-`completeSignIn` נמחקות |
| `login.html`, `js/pages/login.js` | ארבעת הכרטיסים לפי DESIGN. הבדיקות הקיימות (מייל ו-"Did you mean") נשארות |
| `reset-password.html`, `js/pages/reset-password.js` | חדשים: סיסמה חדשה וקישור שפג |
| `css/app.css` | רק מה שחסר: כפתור העין, שורת הקישורים בתחתית הכרטיס, ותיבת השגיאה בכרטיס |
| `spec/plans_backend/milestone-1.md` | המסמך הזה, ובסוף הבנייה גם "מה נבנה" |

## הסדר: מה את עושה ומה אני עושה
אני מנחה כל צעד שלך מסך אחרי מסך, וממתינה ל"בוצע" לפני הצעד הבא.

| # | מי | מה |
|---|---|---|
| 1 | את | **Vercel:** פתיחת חשבון (עם GitHub), ייבוא `GamOrly/TripWise`, Framework: Other, בלי פקודת בנייה. מקבלים כתובת `https://<project>.vercel.app` |
| 2 | אני, באישורך | **Supabase:** יצירת הפרויקט `tripwise` דרך ה-connector (חינם, באזור קרוב לישראל), ושליפת הכתובת והמפתח הציבורי ל-`js/config.js` |
| 3 | את | **הגדרות Auth בדשבורד:** Confirm email פעיל, סיסמה מינימלית 8, Site URL ו-Redirect URLs (ARCHITECTURE 5.1). בדיקת Rate Limits של המיילים |
| 4 | אני | **הקוד:** כל הקבצים בטבלה למעלה |
| 5 | את | **מפתחות:** Anthropic (חשבון, 5$ קרדיט, תקרה חודשית, מפתח), Pexels (חשבון, בקשת מפתח), ו-`service_role` של Supabase. שמירה ב-Vercel, ו-`ANTHROPIC_API_KEY` ו-`PEXELS_API_KEY` גם ב-`.env.local`. ב-Milestone 1 הם עוד לא בשימוש. שומרים אותם עכשיו כדי שיהיו מוכנים ב-Milestone 4 |
| 6 | יחד | **מגבלת המיילים:** אם המגבלה נמוכה מדי לבדיקות, מחברים SMTP משלך (החלטה שלך, עם הנחיה) |

## הרצה: מה בודקים
- כל הדפים נפתחים בכתובת Vercel. דחיפה ל-`main` מעדכנת אותה לבד.
- הרשמה ← מייל אישור ← לחיצה ← My Trips.
- כניסה לפני אישור המייל נחסמת ומציגה "Please confirm your email first.".
- סיסמה שגויה ומייל שלא קיים: אותה הודעה, "Email or password is incorrect.".
- הרשמה עם מייל קיים: "Check your email", ולא נוצר חשבון שני.
- איפוס סיסמה מקצה לקצה: הסיסמה הישנה כבר לא עובדת, והחדשה עובדת. קישור שנוצל מציג "This link has expired or was already used.".
- `index.html`, `create.html`, `compare.html` ו-`plan.html` בלי session מעבירים ל-`login.html`.
- אחרי Sign out, "חזרה" בדפדפן לא מציגה את My Trips.
- אף שגיאה גולמית של Supabase לא מוצגת (למשל בניתוק רשת).
- חיפוש בריפו לא מוצא סוד: בדיקה של `service_role`, `sk-ant`, ותבנית של JWT שאינה המפתח הציבורי.
- בדיקה במסך של 375px.

## דחיפה
Commit ל-`main`, ואחריו Vercel מעדכן את הלינק החי.

## מה נבנה (09.12.2026)
- **Vercel:** הפרויקט `tripwise` מחובר לריפו. כתובת: https://tripwise-pi-tan.vercel.app
- **Supabase:** הפרויקט `tripwise` (מזהה `wfdjoasrcaqrmtrlhybi`, אזור `eu-central-1`, תוכנית חינמית), נוצר דרך ה-connector.
- **הגדרות Auth (נעשו בדשבורד):** הרשמה פתוחה, Confirm email פעיל, סיסמה מינימלית 8. Site URL: כתובת Vercel. Redirect URLs: `https://tripwise-pi-tan.vercel.app/**` ו-`http://localhost:3000/**`.
- **מגבלת מיילים:** בשירות המובנה 2 מיילים בשעה, ורק לכתובות של חברי הצוות ב-Supabase. **החלטה:** בודקים קודם עם המייל שלך, ומחברים SMTP של Gmail בסוף המיילסטון, לפני שמשתפים את האתר.
- **`js/config.js`:** הכתובת והמפתח הציבורי מסוג `sb_publishable_…` (המומלץ במקום ה-anon הישן).
- **`js/auth-ui.js`** (קובץ שלא היה בתוכנית): החלקים המשותפים ל-`login.html` ול-`reset-password.html`: אייקונים בשדות, כפתור העין, שגיאות שדה, תיבת שגיאה, מצב שליחה, והצעת "Did you mean".
- **טקסט שנוסף:** "Choose a password that is different from your current one." כשסיסמה חדשה זהה לישנה. נוסף לרשימה ב-PRD.
- **קישור אישור שפג** שנפתח ב-`index.html` מעביר ל-`login.html?link=expired`, ושם מוצג "This link has expired or was already used.".
- **נבדק מקומית (375px):** מסכי Sign in, Create account, Forgot password ו-Set new password (קישור שפג). שגיאות שדה. כניסה עם מייל שלא קיים מול Supabase האמיתי מציגה "Email or password is incorrect.". `create.html` ו-`plan.html` בלי session מעבירים ל-`login.html`. חיפוש סודות בריפו: נקי.

## הרצה בכתובת Vercel (09.12.2026)
| בדיקה | תוצאה |
|---|---|
| כל הדפים נפתחים ב-https://tripwise-pi-tan.vercel.app, ודחיפה ל-`main` מעדכנת לבד | עבר |
| הרשמה ← מייל אישור ← לחיצה (בטלפון) ← My Trips. הקישור עובד גם במכשיר אחר | עבר |
| כניסה במחשב עם מייל וסיסמה ← My Trips | עבר |
| סיסמה שגויה ומייל שלא קיים: "Email or password is incorrect." | עבר |
| Sign out ← מסך הכניסה. "חזרה" לא זמינה, כי אין דף קודם | עבר |
| Sign out ואז "קדימה" לדף טיול: נמצא באג (הדף חזר מהזיכרון במצב בעלים). תוקן: `trip.html` נטען מחדש כצופה, ו-Italy מציג "This trip is not available." (נבדק במחשב עם כניסה מדומה) | עבר אחרי תיקון |
| איפוס סיסמה: Forgot password ← מייל ← Set a new password ← "Your password was updated." ← My Trips | עבר |
| אחרי האיפוס: הסיסמה הישנה נדחית, והחדשה עובדת | עבר |
| `create.html` ו-`plan.html` בלי session מעבירים ל-`login.html` | עבר |
| חיפוש סודות בריפו | נקי |

**נשאר במיילסטון:** מפתחות (Anthropic, Pexels, `service_role`), SMTP של Gmail, ואישור סופי.

## מפתחות (09.12.2026)
- **Anthropic:** קרדיט $5, בלי Auto-reload, תקרה חודשית $10. מפתח `tripwise-vercel`, בתוקף עד 30.6.2027 (לחדש לפני כן אם הפרויקט עוד בשימוש).
- **ב-Vercel (Environment Variables):**
  - Config, בכל הסביבות: `ANTHROPIC_MODEL` = `claude-haiku-5-5`, `AI_DAILY_LIMIT` = `50`, `SUPABASE_URL`.
  - Secret: `ANTHROPIC_API_KEY` (Production, Preview, Development), `SUPABASE_SERVICE_ROLE_KEY` (Production ו-Preview בלבד; מפתח מסוג `sb_secret_` מ-Supabase → API Keys).
- **Redeploy:** לא נדרש עכשיו, כי אין עדיין קוד שקורא את המשתנים. הדחיפה הבאה תבנה עם כולם.
- **Pexels:** בדף ה-API כתוב שהנפקת מפתחות חדשים מושהית. **הוחלט:** לדחות את מאגר התמונות השני ל-Milestone 4, ואז לבדוק אם Pexels חזרה, או לבחור חלופה (Unsplash, Wikimedia Commons או Openverse). עד אז: ויקיפדיה ← תמונת ברירת מחדל.
- **`.env.local`:** נדחה ל-Milestone 4. שם ייווצר מפתח Anthropic נפרד, `tripwise-dev`, לבדיקה במחשב.
- **נשאר במיילסטון:** SMTP של Gmail, ואישור סופי.

## תיקוני פרונט מהמדריך (10.12.2026)
1. **עיר במלון:** שדה City בחלון המלון (ערי המסלול ו-"Other…"), העיר בכרטיס, ואזהרה "Your route is in [city] on these nights." כשהעיר לא תואמת למסלול. `hotels[].city` נכנס לסכמה ב-Milestone 2.
2. **חלון שיתוף:** כפתור Share במקום המתג. החלון כולל את המתג, הקישור, "Copy link" ו-"Send…" בטלפון. הקישור יעבוד אצל אחרים רק אחרי Milestone 3.
3. **מסך הכניסה:** שם המוצר והכרטיס ממורכזים במסך, ולא מוצמדים לתחתית.
- נבדק מקומית ב-375px ובמחשב: בחירת עיר, אזהרה, "Other…" עם שגיאה, פתיחה וכיבוי של השיתוף, כפתור ההעתקה (בתצוגה המקומית ההעתקה חסומה, ומוצגת ההודעה החלופית), ומסך הכניסה.

## אישור
Milestone 1 אושר ב-10.12.2026. **פתוח להמשך:** SMTP של Gmail (לפני שמשתפים את האתר עם אחרים), ומאגר תמונות שני (Milestone 4).
