"""Check rotated first-person camera and real crowd rendering in the ski scene."""
import json
from importlib import import_module

from companion_field import PREFS,inject,shot
harness=import_module('tips-camera')

def run(browser,url,out):
    page=browser.new_page(viewport={'width':390,'height':820},device_scale_factor=1.2,has_touch=True,is_mobile=True)
    prefs=dict(PREFS,gender='male',gear='board',color='#476d91',view='first',outsideView='follow')
    page.add_init_script('localStorage.setItem("ridgeline.preferences.v1",'+json.dumps(json.dumps(prefs))+');')
    page.route('**/src/world.js*',inject)
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto(url,wait_until='domcontentloaded')
    page.locator('#home [data-act=start]').tap()
    page.locator('#hud:not([hidden])').wait_for(timeout=95000)
    results={}
    for gear,gender,route,along,speed in [('board','male','wanlong-piste-19',390,8.3),('ski','male','wanlong-gold',242,13.6)]:
        page.evaluate("""([g,u,route,along,speed])=>{
          companionField.equip(g,u);companionField.start('first',along,route,speed);companionField.advance(11,false,speed);
        }""",[gear,gender,route,along,speed])
        for angle,yaw,pitch in [('forward',0,0),('side-down',1.03,-.61),('steep-down',-.57,-1.28),('back',2.71,-.28)]:
            frame=page.evaluate('([yaw,pitch])=>companionField.firstLook(yaw,pitch)',[yaw,pitch])
            for name in ['Shell jacket','Snow pants','Left jacket sleeve','Left trouser leg']:
                assert frame['seen'][name],(gear,angle,name)
            for name in ['Helmet and goggles','Detachable helmet']:
                assert not frame['seen'][name],(gear,angle,name)
            if angle=='steep-down':assert frame['pitch'] < -1.36,frame
            if angle=='back':assert frame['selfAtCenter'] is None or frame['selfAtCenter']>.40,(gear,frame)
            shot(page,out,gear+'-'+angle)
            results[gear+'-'+angle]=frame
    assert page.evaluate('companionField.chatScene()')==[
        {'gear':'board','seated':True,'chatting':True},{'gear':'ski','seated':False,'chatting':True}]
    shot(page,out,'mixed-chat')
    assert not errors,errors
    (out/'first-person.json').write_text(json.dumps(results,indent=2)+'\n')
    print('PASS first-person full body below head, plus standing skier and seated snowboarder',flush=True)
    page.close()

harness.run=run
if __name__=='__main__':harness.main()
