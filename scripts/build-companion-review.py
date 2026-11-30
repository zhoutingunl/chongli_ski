"""Create one private-review handoff HTML from actual game-rendered film clips."""
import argparse
import base64
from html import escape
from pathlib import Path

ANIMALS=[
    ('husky','幼年哈士奇','保留之前修过的腮颈接缝 · 原生走、跑、慢跑'),
    ('collie','边境牧羊犬','黑白毛色 · 原生奔跑'),
    ('shiba','柴犬','保留原模型和卷尾 · 骨骼补做跑姿'),
    ('bengal','孟加拉猫','保留原模型和斑纹 · 骨骼补做跑姿'),
]
HTML='''<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark"><title>雪道伴跑 · 万龙金龙道实录</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101b25;color:#f5f3e8;font:15px/1.55 system-ui,-apple-system,"PingFang SC",sans-serif}
main{max-width:960px;margin:auto;padding:20px 16px calc(20px + env(safe-area-inset-bottom))}
header{margin:0 0 16px}.eyebrow{letter-spacing:.14em;color:#e8c681;font-size:11px;font-weight:650}
h1{font:650 clamp(27px,6vw,43px)/1.14 system-ui;margin:4px 0 6px;letter-spacing:-.035em}p{margin:0;color:#b8cad5}
.field{display:grid;gap:16px}nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:13px}
button{appearance:none;min-height:44px;border:1px solid #496273;border-radius:7px;color:#e3edf3;background:#233542;padding:5px 4px;font-family:inherit;font-weight:600;font-size:13px;line-height:1.25;cursor:pointer}
button[aria-pressed=true]{border-color:#e6c58b;background:#e6c58b;color:#15202a}button:hover{border-color:#efcf91}button:focus-visible{outline:2px solid white;outline-offset:2px}
h2{font-size:18px;margin:1px 0}.detail{font-size:13px;color:#c0cfde;min-height:2.9em}
.stage{position:relative;margin:auto;width:min(100%,410px);background:#1a2a39;border:1px solid #3d596b;border-radius:10px;overflow:hidden}
video{display:block;width:100%;aspect-ratio:9/19.48;max-height:75dvh;object-fit:contain;background:#182a38}
.tag{margin:0;text-align:center;color:#cedde6;font-size:12px;padding:8px}
.help{margin:12px auto 0;color:#b6c9d3;font-size:12px}.field>section{min-width:0}
@media(min-width:760px){main{padding-top:30px}.field{grid-template-columns:minmax(0,1fr) minmax(310px,430px);gap:34px;align-items:start}nav{grid-template-columns:repeat(3,minmax(0,1fr))}.stage{width:100%}}
</style></head><body><main>
<header><span class="eyebrow">万龙金龙道 / H5 实机</span><h1>雪道伴跑</h1><p>人物滑雪，猫狗在雪地上用四足跟跑。</p></header>
<div class="field"><section><nav aria-label="选择伙伴">__BUTTONS__</nav>
<h2 id="name">幼年哈士奇</h2><p class="detail" id="detail" aria-live="polite"></p>
<p class="help">点击角色切换。每段依次为竖屏追尾、侧面、正面。手机若未自动播放，点一下播放键即可。</p>
</section><figure class="stage">
<video controls playsinline muted loop preload="metadata" aria-label="万龙金龙道实机录像"></video>
<figcaption class="tag">实际游戏画面 · 非静态稿</figcaption>
</figure></div></main>
__ASSETS__
<script>
const buttons=[...document.querySelectorAll('[data-pet]')],video=document.querySelector('video');
let current='',url='';
function choose(button){
 if(button.dataset.pet===current)return;
 const old=url;current=button.dataset.pet;
 buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
 document.getElementById('name').textContent=button.textContent;
 document.getElementById('detail').textContent=button.dataset.detail;
 const encoded=document.getElementById('clip-'+current).textContent;
 const bytes=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
 url=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));
 video.src=url;video.play().catch(()=>{});
 if(old)URL.revokeObjectURL(old);
}
buttons.forEach(b=>b.addEventListener('click',()=>choose(b)));choose(buttons[0]);
</script></body></html>'''

def render(folder,output):
    buttons=''.join(f'<button type="button" data-pet="{key}" data-detail="{escape(info,quote=True)}" aria-pressed="false">{escape(label)}</button>' for key,label,info in ANIMALS)
    assets='\n'.join(f'<script type="application/octet-stream" id="clip-{key}">'+base64.b64encode((folder/(key+'.mp4')).read_bytes()).decode()+'</script>' for key,_,__ in ANIMALS)
    output.write_text(HTML.replace('__BUTTONS__',buttons).replace('__ASSETS__',assets),encoding='utf8')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('folder',type=Path);parser.add_argument('output',type=Path)
    args=parser.parse_args();render(args.folder,args.output)
