import ctypes as c
import base64
import io
from ctypes.util import find_library
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageChops
import random
import re
import colorsys
import math

ROOT = Path(__file__).resolve().parent
OUT = ROOT.parent / 'assets'
rsvg = c.CDLL(find_library('rsvg-2'))
ptr = c.c_void_p
rsvg.rsvg_handle_new_from_data.restype = ptr
rsvg.rsvg_handle_new_from_data.argtypes = [c.c_char_p, c.c_size_t, ptr]
rsvg.rsvg_handle_get_pixbuf.restype = ptr
rsvg.rsvg_handle_get_pixbuf.argtypes = [ptr]
rsvg.gdk_pixbuf_savev.argtypes = [ptr, c.c_char_p, c.c_char_p, ptr, ptr, ptr]


def render(svg, name, width):
    data = svg.encode()
    handle = rsvg.rsvg_handle_new_from_data(data, len(data), None)
    if not handle:
        raise ValueError(f'Cannot parse {name} SVG')
    buf = rsvg.rsvg_handle_get_pixbuf(handle)
    path = OUT / (name + '.png')
    if not buf or not rsvg.gdk_pixbuf_savev(buf, bytes(path), b'png', None, None, None):
        raise RuntimeError(f'Cannot render {name} PNG')
    im = Image.open(path).convert('RGBA')
    if name == 'cover' and (im.size != (1280, 720) or im.getchannel('A').getextrema() != (255, 255)):
        raise ValueError('Expected a complete opaque 1280×720 cover')
    im.resize((width, round(width * im.height / im.width)), Image.Resampling.LANCZOS).save(path, optimize=True)


def pilots():
    fox = (ROOT / 'ace.svg').read_text()
    render(fox, 'fox', 1080)
    def blue(match):
        color = match[0][1:]
        r, g, b = [int(color[i:i+2], 16)/255 for i in (0, 2, 4)]
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        if h < .061 or h > .915:
            h = (.54 + (1.04 - (h if h > .5 else 1 + h)) * .95) % 1
            return '#%02x%02x%02x' % tuple(round(x*255) for x in colorsys.hsv_to_rgb(h, s, v))
        return match[0]
    rabbit = re.sub('#[0-9a-f]{6}', blue, fox)
    face = fox[fox.index('<!-- end ears -->'):fox.index('<path d="M354 383')]
    rabbit = rabbit[:rabbit.index('<!-- ears -->')] + '''
    <g stroke="#713f48" stroke-width="6"><path fill="url(#cream)" d="M330 126C220 49 254 -58 394 100L500 119C633 -62 675 42 556 160Z"/>
    <path fill="#ffad99" stroke="none" d="M333 110Q220 -36 372 103Z M532 116Q635 -53 555 135Z"/></g>''' + face + rabbit[rabbit.index('<path d="M354 383'):]
    rabbit = rabbit.replace('url(#fur)', 'url(#cream)').replace('#bd4824', '#deb088').replace('#ffbd86', '#ebb8a6')
    rabbit = rabbit.replace('#361f2d', '#e26f69')
    rabbit = rabbit.replace('viewBox="0 0 900 700"', 'viewBox="0 -22 900 722"')
    render(rabbit, 'rabbit', 720)


def sky():
    rand = random.Random(742)
    W, H = 1920, 1080
    scene = Image.new('RGB', (W, H))
    draw = ImageDraw.Draw(scene)
    stops = [(0,(39,151,237)), (.42,(95,201,255)), (.75,(162,229,255)),(1,(255,244,210))]
    for (t0,a),(t1,b) in zip(stops,stops[1:]):
        for y in range(int(H*t0), int(H*t1)):
            t=(y/H-t0)/(t1-t0)
            draw.line((0,y,W,y),tuple(round(x+(z-x)*t) for x,z in zip(a,b)))
    rays=Image.new('RGBA', (W,H))
    rd=ImageDraw.Draw(rays)
    for i in range(36):
        x=rand.randint(-500,W)
        y=rand.randint(70,820)
        w=rand.randint(40,620)
        rd.polygon([(x,y),(x+w,y-w*.134),(x+w*.38,y-w*.035)],fill=(255,255,255,rand.randint(7,40)))
    for x in (200,400,990,1480):
        rd.polygon([(x,H),(2050,-200),(x+rand.randint(90,280),H)], fill=(255,255,213,25))
    scene.paste((255,255,228),(0,0,W,H),rays.getchannel('A').filter(ImageFilter.GaussianBlur(4)))

    def bank(blobs, palette, blur, alpha=255):
        mask=Image.new('L',(W,H))
        d=ImageDraw.Draw(mask)
        for x,y,r in blobs:
            for i in range(27):
                a=rand.random()*math.tau
                k=rand.uniform(.16,.45) if i else 1
                dx,dy=(math.cos(a)*(1-k*.6)*r,math.sin(a)*(1-k*.45)*r*.76) if i else (0,0)
                d.ellipse((x+dx-r*k,y+dy-r*k*.84,x+dx+r*k,y+dy+r*k*.84),fill=255)
        layer=Image.new('RGB',(W,H),palette[0])
        for i,col in enumerate(palette[1:]):
            amt=int(blobs[0][2]*(.11,.43,.81)[i])
            m=ImageChops.offset(mask, -int(amt*.3), amt)
            ImageDraw.Draw(m).rectangle((0,0,W,amt),fill=0)
            m=m.filter(ImageFilter.GaussianBlur(amt*.18+2))
            layer.paste(col, (0,0,W,H),m)
        mask=mask.filter(ImageFilter.GaussianBlur(blur))
        if alpha<255: mask=mask.point(lambda v: v*alpha//255)
        scene.paste(layer,mask=mask)
    white=['#fffef4','#fffdf4','#e7f9ff','#b3ddff']
    deep=['#fffbed','#fffef7','#ceeaff','#88baff']
    bank([(180,320,153),(-42,260,233),(353,412,84),(350,465,160),(484,476,68)],white,3,130)
    bank([(1730,299,121),(1580,340,71),(1880,280,218),(1930,460,280)],white,3,182)
    bank([(1350,440,55),(1438,442,35),(1337,456,110)],white,3,115)
    for x,y,r in [(840,171,75),(99,69,61),(1252,306,57),(580,300,31),(1480,135,54)]:
        bank([(x,y,r),(x-r*1.3,y+r*.48,r*.56),(x+r,y+r*.45,r*.62)], white, 2, 78)
    for j in range(3):
        bank([(x,rand.randint(766,951)+j*93,rand.randint(110,211)) for x in range(-80,2060,162)],white,3,88+j*48)
    bank([(40,730,300),(290,842,180),(-120,571,222),(404,896,144),(587,958,92)],deep,2)
    bank([(1921,695,340),(1720,812,217),(1580,946,224),(1368,1010,129)],deep,2)
    bank([(x,rand.randint(1056,1180),rand.randint(136,235)) for x in range(-40,2050,180)],deep,2)
    bank([(28,979,230),(212,1086,187),(1667,1160,230),(1940,929,246)],white,1)
    noise = Image.frombytes('L', (W,H), rand.randbytes(W*H)).point(lambda v: 123 + v*10//256)
    scene = Image.blend(scene, noise.convert('RGB'), .13)
    scene.save(OUT/'sky.webp',quality=92)


def cover():
    def image(name, x, y, width, angle=0):
        im = Image.open(OUT / name)
        height=round(width*im.height/im.width)
        stream=io.BytesIO()
        im.resize((width,height), Image.Resampling.LANCZOS).save(stream,format='PNG',optimize=True)
        data=base64.b64encode(stream.getvalue()).decode()
        return f'<image x="{x}" y="{y}" width="{width}" height="{height}" transform="rotate({angle} {x+width//2} {y+height//2})" href="data:image/png;base64,{data}"/>'
    output = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720">',
              image('sky.webp',0,0,1280), image('isle.png',-74,352,372,5), image('isle.png',1066,488,240),
              '<path fill="#fffc" d="M680 434L1310 240L682 404ZM752 459L1310 307L737 443ZM817 495L1310 378L826 481Z"/>',
              image('rabbit.png',943,67,265,7), image('fox.png',243,66,765,-7),
              '<defs><linearGradient id="gold" x2=".2" y2="1"><stop stop-color="#ffffa5"/><stop offset=".5" stop-color="#ffe142"/><stop offset="1" stop-color="#ff971a"/></linearGradient></defs>']
    for x,y,k,a in [(150,270,1.27,-25),(342,145,.72,16),(1068,425,1.04,18),(898,624,.57,-23)]:
        output.append(f'<g transform="translate({x} {y}) rotate({a}) scale({k})"><path d="M0 -49L15 -17L48 -11L24 13L30 46L0 30L-30 46L-24 13L-48 -11L-15 -17Z" fill="url(#gold)" stroke="#eda124" stroke-width="6" stroke-linejoin="round"/><path d="M-31 -6L-10 -10L-3 -24" fill="none" stroke="white" stroke-width="7" stroke-linecap="round"/></g>')
    svg = '\n'.join(output + ['</svg>'])
    (ROOT.parent/'cover.svg').write_text(svg)
    render(svg, 'cover', 1280)


if __name__ == '__main__':
    pilots()
    sky()
    render((ROOT / 'isle.svg').read_text(), 'isle', 660)
    cover()
