// Bir hesaba yönetici rolü verir ya da geri alır. Rol bilerek API'den
// değiştirilemiyor; yalnızca veritabanına erişimi olan biri bu betikle verir.
//
//   npm run set-role -- <e-posta> <admin|user>
//
// Hangi veritabanına bağlanacağını .env'deki MONGO_URI belirler (yerel ya da
// Atlas). Bağlantı adresi gizli bilgi içerebileceği için ekrana yazılmaz.
require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const User = require("../models/User");

const ROLES = ["admin", "user"];

async function main() {
  const [email, role] = process.argv.slice(2);
  if (!email || !ROLES.includes(role)) {
    console.error("Kullanım: npm run set-role -- <e-posta> <admin|user>");
    process.exitCode = 1;
    return;
  }
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI tanımlı değil (.env).");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(process.env.MONGO_URI);
  try {
    const user = await User.findOneAndUpdate(
      { email: email.toLowerCase().trim() },
      { role },
      { returnDocument: "after" }
    );
    if (!user) {
      console.error(`Bu e-postayla bir hesap yok (veritabanı: ${mongoose.connection.name}).`);
      process.exitCode = 1;
      return;
    }
    console.log(`${user.email} → ${user.role} (veritabanı: ${mongoose.connection.name})`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error("Rol güncellenemedi:", error.message);
  process.exitCode = 1;
});
