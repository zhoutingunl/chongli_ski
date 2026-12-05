"""Verify the home, independent portrait rotation and live environment controls."""
import argparse
import os
from pathlib import Path
import socket
import subprocess
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
from run import check_lobby, ROOT

def product(page,url,out):
    problems=[]
    page.on('pageerror',lambda e:problems.append(str(e)))
    page.goto(url)
    page.locator('#resort-choices [aria-pressed=true]').wait_for()
    assert page.locator('#kit-companion').inner_text()=='无伴跑'
    assert page.locator('#home-companion').bounding_box()['y']<page.locator('.depart-summit').bounding_box()['y']
    assert page.locator('[data-act=companion-launch],[data-act=scenery-start],#scenery-desk').count()==0
    page.screenshot(path=out/'home.png')
    page.locator('#home-companion').click()
    panel=page.locator('#panel')
    assert panel.locator('[data-preview][data-kind=pet]').count()==4
    assert panel.locator('[data-choice=companionId][data-value=off][aria-pressed=true]').count()==1
    assert panel.locator('.portrait-render').count()==4
    assert '拖动观察' in panel.locator('[data-preview=bengal]').get_attribute('aria-label')
    panel.locator('[data-choice=companionId][data-value=bengal]').click()
    page.screenshot(path=out/'companion.png')
    panel.locator('[data-act=close-panel]').click()
    assert page.locator('#kit-companion').inner_text()=='孟加拉猫'
    page.locator('#home-rider').click()
    assert panel.locator('.portrait-render').count()==4
    assert panel.locator('[data-choice=companionId]').count()==0
    page.screenshot(path=out/'rider.png')
    panel.locator('[data-act=close-panel]').click()
    page.locator('#home [data-act=environment]').click()
    assert panel.locator('[data-choice=artScene]').count()==0
    panel.locator('[data-choice=artEnabled][data-value=on]').click()
    assert panel.locator('[data-choice=artScene]').count()==7
    assert panel.locator('[data-choice=artScene][aria-pressed=true]').get_attribute('data-value')=='auto'
    panel.locator('[data-choice=artScene][data-value=ink]').click()
    page.screenshot(path=out/'environment.png')
    panel.locator('[data-act=close-panel]').click()
    page.reload()
    page.locator('#home [data-act=environment]').click()
    assert panel.locator('[data-choice=artScene][aria-pressed=true]').get_attribute('data-value')=='ink'
    panel.locator('[data-choice=artEnabled][data-value=off]').click()
    assert panel.locator('[data-choice=artScene]').count()==0
    assert not problems,problems
    print('PASS portrait rotations, companion and art defaults, preferences, and home order',flush=True)

def main():
    ap=argparse.ArgumentParser();ap.add_argument('out',type=Path);ap.add_argument('--layout',action='store_true');a=ap.parse_args()
    out=a.out.resolve();out.mkdir(parents=True,exist_ok=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    url=f'http://127.0.0.1:{port}'
    js=f"import{{createServer}}from 'vite';await(await createServer({{server:{{host:'127.0.0.1',port:{port},strictPort:true,hmr:false,watch:null}}}})).listen()"
    proc=subprocess.Popen(['node','--input-type=module','-e',js],cwd=ROOT,stdout=subprocess.DEVNULL)
    try:
        for _ in range(80):
            try:
                with urlopen(url,timeout=.5): break
            except OSError:time.sleep(.12)
        with sync_playwright() as p:
            b=p.chromium.launch(channel='chrome',args=['--use-angle=metal','--ignore-gpu-blocklist','--mute-audio'])
            page=b.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
            product(page,url,out);page.close()
            if a.layout:check_lobby(b,url)
            b.close()
    finally:
        proc.terminate();proc.wait(timeout=10)
if __name__=='__main__':main()
