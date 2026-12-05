"""Bake the fitting-room contact sheets from the playable rig (Playwright, Pillow)."""
import base64
import io
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.request

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CELL = (154, 220)
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
origin = f"http://127.0.0.1:{port}"
server = subprocess.Popen(["node", "node_modules/vite/bin/vite.js", "--host", "127.0.0.1",
                           "--port", str(port), "--strictPort"], cwd=ROOT, stdout=subprocess.DEVNULL)
try:
    for _ in range(120):
        try:
            urllib.request.urlopen(origin, timeout=1).close()
            break
        except OSError:
            time.sleep(.2)
    with sync_playwright() as browser:
        chromium = browser.chromium.launch(channel="chrome", args=["--use-angle=metal", "--ignore-gpu-blocklist"])
        page = chromium.new_page()
        page.route("**/fitting-bake", lambda route: route.fulfill(content_type="text/html", body="<body></body>"))
        page.goto(origin+"/fitting-bake")
        roles, keys, companion_ids = page.evaluate("""async ([w,h])=>{
          const T=await import('/node_modules/three/build/three.module.js');
          const {createRider}=await import('/src/rider.js');
          const {riderRoles,colourKeys}=await import('/src/wardrobe.js');
          const r=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
          r.setClearColor(0,0);r.setSize(w*2,h*2);r.outputColorSpace=T.SRGBColorSpace;
          r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.13;
          const scene=new T.Scene(),key=new T.DirectionalLight(0xffe3c8,2.45),rim=new T.DirectionalLight(0xc7deff,2.15);
          scene.add(new T.HemisphereLight(0xf6f5ff,0xb1c0d1,1.8),key,rim);
          window.renderLook=async(gender,color,gear)=>{
            const model=createRider({gender,color,gear});scene.add(model.group);
            const state={mode:'summit',speed:0,slope:0};
            for(let i=1;i<=6;i++)model.update(state,1/60,i/60);
            const cells=[];
            for(const [x,z] of [[.94,3.4],[-.94,-3.4],[3.45,0]]){
              const small=model.dimensions.isChild;
              const height=small?1.65:1.98;
              const centre=small?.66:.83;
              const cam=new T.OrthographicCamera(-height*w/h/2,height*w/h/2,height/2,-height/2,.01,16);
              cam.position.set(x,centre+.62,z);
              cam.lookAt(0,centre,.025);key.position.set(x*.38-2.2,3.8,z*.83+1);rim.position.set(2.7,2.3,-z*.70);
              r.render(scene,cam);cells.push(r.domElement.toDataURL('image/png').split(',')[1]);
            }
            model.dispose();r.renderLists.dispose();return cells;
          };
          window.renderCompanion=async id=>{
            const {createCompanion}=await import('/src/companion-model.js');
            const pet=await createCompanion(id,()=>0);
            scene.add(pet.group);
            pet.update({speed:0,heading:0},0,0);
            const [w,h,d]=pet.stats.size, centre=h*.46;
            const cam=new T.PerspectiveCamera(28,1,.01,30);
            r.setSize(384,384);
            const cells=[];
            const distance=Math.max(w,h,d)*2.45+.08;
            for(const [x,z] of [[.51,.86],[.43,-.91],[1,0]]){
              cam.position.set(x*distance,centre+distance*.20,z*distance);
              cam.lookAt(0,centre,.02);key.position.set(x*3.4,4,z*3.6);rim.position.set(-x*3.4,2.4,-z*3.3);
              r.render(scene,cam);cells.push(r.domElement.toDataURL('image/png').split(',')[1]);
            }
            pet.dispose();r.renderLists.dispose();
            return cells;
          };
          const {companionIds}=await import('/src/pet-config.js');
          return [riderRoles,colourKeys,companionIds];
        }""", list(CELL))
        def place(sheet, data, x, y):
            frame = Image.open(io.BytesIO(base64.b64decode(data))).convert("RGBA")
            frame = frame.resize(CELL, Image.Resampling.LANCZOS)
            sheet.paste(frame, (x*CELL[0], y*CELL[1]))

        art = ROOT / "public" / "assets" / "art"
        gears=() if "--pets-only" in sys.argv else ("ski",) if "--ski-only" in sys.argv else ("ski","board")
        for gear in gears:
            target = art / f"fitting-{gear}.webp"
            only_boy = "--new-riders" in sys.argv and target.exists() and Image.open(target).size == (CELL[0]*len(keys), CELL[1]*len(roles)*3)
            sheet = (Image.open(target).convert("RGBA") if only_boy else
                     Image.new("RGBA", (CELL[0]*len(keys), CELL[1]*len(roles)*3)))
            for y, role in enumerate(roles):
                if only_boy and role != "boy":
                    continue
                for x, colour in enumerate(keys):
                    views = page.evaluate("args=>renderLook(...args)", [role, colour, gear])
                    for view, data in enumerate(views):
                        place(sheet, data, x, y*3+view)
            sheet.save(target, quality=88, method=5, alpha_quality=94)
            print(f"{target.name}: {target.stat().st_size} bytes", flush=True)
        if "--riders-only" not in sys.argv:
            cell=192
            sheet=Image.new("RGBA",(len(companion_ids)*cell,3*cell))
            for x,id in enumerate(companion_ids):
                views=page.evaluate("id=>renderCompanion(id)",id)
                for y,data in enumerate(views):
                    frame=Image.open(io.BytesIO(base64.b64decode(data))).convert("RGBA")
                    sheet.paste(frame.resize((cell,cell),Image.Resampling.LANCZOS),(x*cell,y*cell))
            path=art/"fitting-pets.webp"
            sheet.save(path,quality=84,method=6,alpha_quality=91)
            print(f"{path.name}: {path.stat().st_size} bytes",flush=True)
        chromium.close()
finally:
    server.terminate()
    try:
        server.wait(timeout=10)
    except subprocess.TimeoutExpired:
        server.kill()
        server.wait()
