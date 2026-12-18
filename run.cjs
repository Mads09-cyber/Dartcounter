const path=require('node:path');
const {execFileSync}=require('node:child_process');
for(const test of ['adaptive-test','score-test','test17','phone-test','color-test','synthetic-test']){
  execFileSync(process.execPath,[path.join(__dirname,test+'.cjs')],{cwd:path.dirname(__dirname),stdio:'inherit'});
}
