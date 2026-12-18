// Puts B.U.D's icon and name on BUD.exe (Windows build only).
import pkg from 'rcedit';
const rcedit = pkg.rcedit || pkg.default || pkg;
await rcedit(process.argv[2], {
  icon: new URL('./bud.ico', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'),
  'version-string': { ProductName: 'B.U.D', FileDescription: "B.U.D's World" },
});
console.log('icon set');
