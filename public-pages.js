import {writeFileSync,copyFileSync,existsSync} from "node:fs";
import QRCode from "qrcode";

const logo='<img src="/logo.png" class="wordmark" alt="Moneta">';
const shots='<figure class="shots"><img src="/overview.png" alt="Moneta phone dashboard"><img src="/insights.png" alt="Financial reports on Android-sized screen"></figure>';
const help='<p>For help, <a href="https://github.com/rashalsekh43-pixel/Moneta/issues/new">open a GitHub issue</a>. Choose a descriptive title such as “Bug report” or “Feature suggestion”. Include the app version and steps to reproduce. Issues are public. Never include account details, financial data, screenshots of private records or security codes.</p>';
const faq=`<details open><summary>Do I need to sign up?</summary><p>Open Moneta and start recording. Choose Profile when you want a cloud account. Merging device records is optional.</p></details>
<details><summary>Can I recover device records?</summary><p>Export an encrypted backup in Profile. To restore it, select Import JSON, review the records and choose Merge or Replace in your local profile. Without a backup, clearing storage or uninstalling can erase your records.</p></details>
<details><summary>Does Moneta move money?</summary><p>No. Accounts and payments are records you enter or review. Stopping a recurring expense does not cancel a provider subscription.</p></details>
<details><summary>How do I close my account?</summary><p>Sign in, open Profile, choose Delete account and confirm with your password. Clear your separate local records on each device as well.</p></details>`;
const download='<a class="button button-secondary" href="/download">Install Android App</a>';
const pages={
 welcome:["Money, made simple.",'<p>Track a purchase, plan for the next bill and see what you can spend today. Start on this device with no registration.</p>'+download+shots+'<h2>Common questions</h2>'+faq],
 about:["About Moneta","<p>Moneta is a personal finance tracker for everyday spending, savings and shared costs. Your local profile lives on your device. You choose whether to move records to a cloud account.</p><h2>How it works</h2><p>Start with an opening balance, record income and purchases, then set a budget. Safe to Spend reserves upcoming commitments before dividing the remainder across the days left.</p>"],
 features:["Explore Moneta","<h2>Everyday money</h2><p>Record cash, cards and UPI purchases. Move money between wallets without counting it as income.</p><h2>Plan ahead</h2><p>Track goals, repayments, split bills, challenges and renewals. Check your spending calendar and download a Wrapped card.</p>"+shots+download],
 privacy:["Privacy and permissions",`<p>Device profiles use encrypted browser storage or Android SQLite with Android Keystore. Anyone with access to your unlocked profile can view it. Browser storage can be cleared or evicted. Keep encrypted backups and their passwords safe.</p>
 <p>Signing in opens a separate cloud workspace. Moneta sends account details and cloud records to Cloudflare. D1 stores password hashes, sessions, financial records and saved chats. Cloud records remain until cleared or deleted. Recovery copies can persist in provider backups. Local recovery copies stay on this device until replaced or erased. Exported files remain wherever you save them.</p>
 <h2>Optional features</h2><p>Receipt scanning runs on your device. Attached images stay on the device and are included in backups. Enhanced answers send questions, context and financial totals to Cloudflare Workers AI with consent. Configured email recovery uses Resend for email addresses and one-time codes.</p>
 <p>Android uses the system unlock prompt, optional reminder notifications and optional notification access. Access is broad. Moneta filters selected payment apps locally and stores parsed suggestions for review. Disable access in Android settings. Never share bank passwords or PINs.</p>
 <h2>Delete data</h2><p>Use Profile → Clear financial data for the current workspace. To delete your cloud account, select Delete account and confirm your password. Remove site or app storage to erase device copies, including any local recovery backup.</p>`],
 terms:["Terms of use","<p>Moneta is a record-keeping tool. Estimates depend on the information you provide. Check balances, subscriptions and obligations against your own records before making financial decisions. Moneta does not make payments or offer credit.</p><p>Use only data you have permission to process. Protect your device, credentials and backups. You are responsible for reviewing imported records, payment suggestions and reminder dates.</p>"],
 support:["Help and support",help+faq],
 faq:["Frequently asked questions",faq+help],
 download:["Moneta for Android",`<div id="release"><strong>Android release coming soon</strong></div><p>Minimum system requirement · Android 6.0 (API 23)</p>
 <img src="/qr.png" width="152" alt="QR code to open this download page on a phone">
 <h2>Installing a signed release</h2><ol><li>Download the APK here and check its SHA-256 checksum.</li><li>Open the file. If prompted, allow installation from your browser for this install.</li><li>Choose Install, then turn off that permission. Back up local records before updating. Keep the existing installation when updating.</li></ol>${shots}<script defer src="/download.js"></script>`]
};
const nav=Object.entries(pages).map(([key])=>`<a href="/${key}">${key}</a>`).join(" ");
for(const [key,[title,body]] of Object.entries(pages)){
  writeFileSync("dist/"+key+".html",`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Moneta</title><link rel="icon" href="/logo.png"><link rel="stylesheet" href="/style.css">
  <body class="public ${key==="welcome"?"intro":""}"><header class="line">${logo}<a class="button button-primary" href="/">Try Moneta</a></header>
  <main><h1>${title}</h1>${body}</main><nav class="shortcuts">${nav}</nav></body></html>`);
}
for(const name of ["overview.png","insights.png","download.js"])if(existsSync(name))copyFileSync(name,"dist/"+name);
await QRCode.toFile("dist/qr.png","https://moneta-d4t.pages.dev/download",{width:304,color:{dark:"#073D35"}});
