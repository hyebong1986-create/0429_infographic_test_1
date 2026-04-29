import { readFileSync, writeFileSync } from 'fs';

const content = readFileSync('src/routes/index.tsx', 'utf8');
const lines = content.split('\n');

// Lines 901-904 are currently:
// 901: "                             </div>"   <- toolbar closing div OK
// 902: "                            </div>"    <- EXTRA div (remove this)
// 903: "                          </div>"      <- closes <div className="relative"> OK
// 904: "                        </div>"        <- closes outer card div OK

// Remove line 902 (index 901)
const before = lines.slice(0, 901);
const after  = lines.slice(902);

const newLines = [...before, ...after];
writeFileSync('src/routes/index.tsx', newLines.join('\n'), 'utf8');
console.log('Removed extra </div> at original line 902. Total lines now:', newLines.length);
