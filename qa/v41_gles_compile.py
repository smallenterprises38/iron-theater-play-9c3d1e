"""Optional Linux Mesa EGL/GLES3 compile/link smoke for exact injected V4.1 snippets.
Does not stand in for the required live Three.js/Chromium render.
Run: python qa/v41_gles_compile.py   (requires libEGL and libGLESv2)
"""
import ctypes as C
import ctypes.util
import json
import os
import pathlib
import subprocess
os.environ.setdefault("EGL_PLATFORM","surfaceless")
os.environ.setdefault("LIBGL_ALWAYS_SOFTWARE","1")
E=C.CDLL(ctypes.util.find_library("EGL") or "libEGL.so.1")
G=C.CDLL(ctypes.util.find_library("GLESv2") or "libGLESv2.so.2")
P=C.c_void_p
I=C.c_int
U=C.c_uint
def bind(lib,name,result,*args):
    f=getattr(lib,name)
    f.restype=result
    f.argtypes=args
    return f
get_display=bind(E,"eglGetDisplay",P,P)
initialize=bind(E,"eglInitialize",U,P,C.POINTER(I),C.POINTER(I))
bind_api=bind(E,"eglBindAPI",U,U)
choose=bind(E,"eglChooseConfig",U,P,C.POINTER(I),C.POINTER(P),I,C.POINTER(I))
pbuffer=bind(E,"eglCreatePbufferSurface",P,P,P,C.POINTER(I))
context=bind(E,"eglCreateContext",P,P,P,P,C.POINTER(I))
make_current=bind(E,"eglMakeCurrent",U,P,P,P,P)
get_string=bind(G,"glGetString",C.c_char_p,U)
create_shader=bind(G,"glCreateShader",U,U)
shader_source=bind(G,"glShaderSource",None,U,I,C.POINTER(C.c_char_p),C.POINTER(I))
compile_shader=bind(G,"glCompileShader",None,U)
shader_iv=bind(G,"glGetShaderiv",None,U,U,C.POINTER(I))
shader_log=bind(G,"glGetShaderInfoLog",None,U,I,C.POINTER(I),P)
create_program=bind(G,"glCreateProgram",U)
attach_shader=bind(G,"glAttachShader",None,U,U)
link_program=bind(G,"glLinkProgram",None,U)
program_iv=bind(G,"glGetProgramiv",None,U,U,C.POINTER(I))
program_log=bind(G,"glGetProgramInfoLog",None,U,I,C.POINTER(I),P)
def require(value,msg):
    if not value: raise RuntimeError(msg)
display=get_display(None)
require(display,"EGL no display")
major,minor=I(),I()
require(initialize(display,C.byref(major),C.byref(minor)),"EGL initialization failed")
require(bind_api(0x30A0),"EGL OpenGL ES bind failed")
attrs=(I*13)(0x3033,1,0x3040,0x40,0x3024,8,0x3023,8,0x3022,8,0x3021,8,0x3038)
config=P(); number=I()
require(choose(display,attrs,C.byref(config),1,C.byref(number)) and number.value>0,"EGL ES3 config failed")
surf=pbuffer(display,config,(I*5)(0x3057,8,0x3056,8,0x3038))
ctx=context(display,config,None,(I*3)(0x3098,3,0x3038))
require(surf and ctx and make_current(display,surf,surf,ctx),"EGL ES3 context failed")
print("GLES version:",get_string(0x1F02).decode(),"renderer:",get_string(0x1F01).decode())
def compile_one(kind,source,label):
    sid=create_shader(kind)
    src=C.c_char_p(source.encode())
    shader_source(sid,1,C.byref(src),None)
    compile_shader(sid)
    status=I()
    shader_iv(sid,0x8B81,C.byref(status))
    if not status.value:
        buf=C.create_string_buffer(16384)
        shader_log(sid,len(buf),None,buf)
        raise RuntimeError(f"{label}: {buf.value.decode()}")
    return sid
root=pathlib.Path(__file__).resolve().parents[1]
probes=json.loads(subprocess.check_output(["node","qa/v41_shader_probes.mjs"],cwd=root))
for probe in probes:
    vs=compile_one(0x8B31,probe["vertex"],probe["name"]+" vertex")
    fs=compile_one(0x8B30,probe["fragment"],probe["name"]+" fragment")
    program=create_program()
    attach_shader(program,vs);attach_shader(program,fs);link_program(program)
    status=I();program_iv(program,0x8B82,C.byref(status))
    if not status.value:
        buf=C.create_string_buffer(16384)
        program_log(program,len(buf),None,buf)
        raise RuntimeError(probe["name"]+": "+buf.value.decode())
    print(probe["name"],"COMPILE/LINK PASS")
print(f"{len(probes)}/{len(probes)} exact injected shader snippets compiled and linked (standalone, not browser).")
