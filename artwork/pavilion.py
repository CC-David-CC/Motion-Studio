"""Build an orthographic paper maquette from scratch. Only needed to replace the WebP artwork.

Run from the project root with bpy 4.5 LTS. Each plate uses the same camera.
A second pass bakes the contact shadows from the pieces above it.
"""
import argparse
import math
from pathlib import Path
import random

import bpy
from mathutils import Vector

args = argparse.ArgumentParser()
args.add_argument("--proof", action="store_true", help="Render only the entire assembled model")
args.add_argument("--width", type=int, default=1344)
args.add_argument("--samples", type=int, default=32)
args.add_argument("--out", type=Path, default=Path("artifacts/renders"))
opts = args.parse_args()
opts.out.mkdir(exist_ok=True, parents=True)
rng = random.Random(204)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.render.resolution_x = opts.width
scene.render.resolution_y = round(opts.width * 4 / 7)
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.threads_mode = "FIXED"
scene.render.threads = 5
scene.cycles.samples = opts.samples
scene.cycles.use_denoising = True
scene.cycles.seed = 35
scene.cycles.max_bounces = 4
scene.cycles.diffuse_bounces = 3
scene.cycles.glossy_bounces = 2
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"


def pigment(hex_value):
    return [((int(hex_value[i:i+2], 16) / 255 + .055) / 1.055)**2.4 for i in (0, 2, 4)] + [1]


def material(name, color, paper=False, roughness=.72):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = pigment(color)
    bsdf.inputs["Roughness"].default_value = roughness
    if paper:
        coord = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 52
        noise.inputs["Detail"].default_value = 3
        noise.inputs["Roughness"].default_value = .78
        links.new(coord.outputs["Object"], noise.inputs["Vector"])
        ramp = nodes.new("ShaderNodeValToRGB")
        for element, factor in zip(ramp.color_ramp.elements, (.53, 1.47)):
            element.color = [c * factor for c in pigment(color)[:3]] + [1]
        links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
        links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = .27
        bump.inputs["Distance"].default_value = .009
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


kraft = material("Kraft stock", "c88948", True)
sand = material("Buff stock", "e6af66", True)
honey = material("Honey stock", "d69b53", True)
light = material("Manila", "f2c484", True)
end = material("Flutes", "be864e")
brown = material("Cut edge", "88502b")
dark = material("Binding", "543220")
ink = material("Graphite", "282422")
window = material("Blue-black paper", "1c3037", roughness=.51)
pane = material("Charcoal", "324348", roughness=.4)
pine = [material("Spruce", color, True) for color in ("426651", "294c3c", "5d7550", "849453")]
cream = material("Ivory", "fff0cd")
plates = {name: [] for name in ("site", "lower", "upper", "roof")}


def mesh(vertices, faces, mat, bevel=0):
    data = bpy.data.meshes.new(mat.name)
    data.from_pydata(vertices, [], faces)
    data.materials.append(mat)
    obj = bpy.data.objects.new(mat.name, data)
    scene.collection.objects.link(obj)
    plates[plate].append(obj)
    if bevel:
        edges = obj.modifiers.new("Rolled edges", "BEVEL")
        edges.width = bevel
        edges.segments = 2
        edges.harden_normals = True
    return obj


def rect(x, y, w, d):
    return [(x, y), (x+w, y), (x+w, y+d), (x, y+d)]


def extrude(plan, z, h, mat, bevel=.008):
    n = len(plan)
    rings = [(x, y, zz) for zz in (z, z+h) for x, y in plan]
    edges = [(i, (i+1) % n, (i+1) % n+n, i+n) for i in range(n)]
    return mesh(rings, [list(reversed(range(n))), list(range(n, n*2))] + edges, mat, bevel)


def box(x, y, z, w, d, h, mat, bevel=.008):
    return extrude(rect(x, y, w, d), z, h, mat, bevel)


def corrugated(x, y, z, w, d, h, mat):
    # A real zigzag strip between two liners catches light inside each flute.
    skin = h * .14
    recess = h * .64
    box(x, y, z, w, d, skin, honey, .004)
    box(x, y, z+h-skin, w, d, skin, mat, .006)
    box(x+recess, y+recess, z+skin, w-2*recess, d-2*recess, h-2*skin, brown)
    corners = rect(x, y, w, d)
    for (x1, y1), (x2, y2) in zip(corners, corners[1:] + corners[:1]):
        length = math.hypot(x2-x1, y2-y1)
        count = 2 * round(length / h * .86)
        ux, uy = (x2-x1)/length, (y2-y1)/length
        vertices = []
        strip = []
        for i in range(count+1):
            u = length*i/count
            alt = z + (skin if i % 2 else h-skin)
            for t in (0, .009):
                for v in (.005, recess):
                    vertices.append((x1+ux*u-uy*v, y1+uy*u+ux*v, alt+t-.0045))
            if i:
                j = (i-1)*4
                for a, b in [(0, 1), (1, 3), (3, 2), (2, 0)]:
                    strip.append((j+a, j+b, j+4+b, j+4+a))
        mesh(vertices, strip, end)


def circle(x, y, r, count=10, angle=0):
    return [(x + r*math.cos(angle+math.tau*i/count), y + r*math.sin(angle+math.tau*i/count)) for i in range(count)]


def fir(x, y, z, height, tone):
    # Scored card folded into standing, pleated trees.
    r = height * rng.uniform(.173, .214)
    extrude(circle(x, y, height*.022), z, height*.7, brown, 0)
    turn = rng.random()
    for k, (low, high, radius) in enumerate([(.16, .88, 1), (.405, 1, .76)]):
        rim = circle(x, y, radius*r, 16, turn + k*.275)
        pts = [(x+(u-x)*(.58 if i%2 else 1), y+(v-y)*(.58 if i%2 else 1),
                z+height*(low+(0 if i%2 else .032))) for i, (u, v) in enumerate(rim)]
        pts.append((x, y, z+height*high))
        tris = [(i, (i+1)%16, 16) for i in range(16)]
        mesh(pts, tris, pine[tone])


def hedge(x, y, z, length, color=0):
    box(x, y, z, length, .31, .2, kraft)
    for i in range(int(length * 6)):
        u = x+.1+i*.16
        v = y+rng.uniform(.105, .2)
        r = rng.uniform(.08, .15)
        base = circle(u, v, r, 7, i)
        pts = [(a, b, z+.2) for a, b in base] + [(a*.76+u*.24, b*.76+v*.24, z+.34+rng.random()*.1) for a, b in base]
        mesh(pts, [(j, (j+1)%7, 7+(j+1)%7, 7+j) for j in range(7)] + [list(range(7, 14))], pine[(i % 2) + color])


plate = "site"
corrugated(-7.4, -3.9, 0, 14.8, 7.8, .22, honey)
# Thin contours taper back from the front edge like a stack of cut plans.
ridge = [(-7.4, -.97), (-7.05, -1.15), (-6.53, -1.88), (-5.65, -2.54),
         (-4.77, -2.9), (-3.32, -3), (-2.38, -3.34), (-1.38, -3.53),
         (-.45, -3.55), (.2, -3.46), (1.23, -3.12), (3.23, -3.06),
         (4.64, -2.9), (5.15, -2.49), (5.78, -2.13), (6.7, -2.07), (7.4, -1.65)]
for i, mat in enumerate((sand, honey, sand, honey)):
    points = [(x, y+i*(.36+.105*math.sin(x*1.7))) for x, y in ridge]
    extrude(points + [(7.4, 3.9), (-7.4, 3.9)], .22+i*.115, .115, mat)
for i in range(7):
    box(.48, -3.884+i*.28, .22, 2.32, .283, .094*(i+1), light)
for tree in [(-6.79, 1.13, .68, 2.47, 2), (-6.47, 2.55, .68, 3.04, 0),
             (-5.83, 1.85, .68, 1.74, 3), (-6.46, -.51, .565, 1.14, 1),
             (-5.98, -1.16, .56, 2.7, 0), (-5.63, -1.95, .45, 1.58, 2),
             (6, 2.95, .68, 2.2, 1), (6.82, 2.31, .68, 2.85, 0),
             (6.45, .65, .68, 1.97, 2), (6.98, -.03, .68, 1.38, 3),
             (6.16, -1.01, .68, 1.15, 1)]:
    fir(*tree)

plate = "lower"
corrugated(-5.19, -1.92, .68, 10.5, 4.82, .205, sand)
deck = .885
story = 1.59
mid = deck + story


def gallery(x, y, z, w, d, h, modules):
    # Painted stock represents glazing. The interior stays open to the exploded view.
    box(x, y+.05, z, w, d-.05, .024, kraft)
    box(x, y+d-.115, z, w, .115, h, sand)
    box(x, y, z, .105, d, h, honey)
    box(x, y+.05, z, w-.04, .04, h, window)
    box(x+w-.09, y+.09, z, .04, d-.18, h, pane)
    for i in range(modules+1):
        u = x+(w-.054)*i/modules
        box(u, y-.017, z, .054, .135, h, light)
    for i in range(1, 5):
        v = y+(d-.06)*i/4
        box(x+w-.097, v, z, .12, .055, h, sand)
    for height in (z+.015, z+h-.105):
        box(x, y-.031, height, w, .133, .09, honey)
        box(x+w-.096, y, height, .13, d, .09, honey)
    for u in (.27, .62):
        box(x+u*w, y+.095, z, .09, d*.68, h, sand)
        box(x+u*w, y+.73*d, z, w*.17, .065, h, honey)
    box(x+w*.54, y+.27*d, z, w*.14, d*.09, h, honey)


def screen(x, y, z, h, count, gap=.155):
    for j in range(count):
        box(x+gap*j, y, z, .073, .26, h, honey, .004)


def rail(x, y, z, w, d):
    h = .39
    for j in range(13):
        box(x+j*w/12, y, z, .021, .024, h, dark, .002)
    for j in range(1, 6):
        box(x+w, y+j*d/5, z, .021, .024, h, dark, .002)
    for height in (.07, h):
        box(x-.008, y-.008, z+height, w+.05, .043, .032, kraft, .004)
        box(x+w-.01, y, z+height, .043, d+.03, .032, kraft, .004)


gallery(-4.6, -.97, deck, 9.04, 3.49, story, 11)
box(-4.76, -1.52, deck, 1.45, 4.25, story-.004, kraft)
box(-3.31, -1, deck, 2.35, .12, story, dark)
screen(-3.28, -1.25, deck, story, 15)
box(1.26, -1.02, deck, .82, .12, story-.15, kraft)
box(1.93, -1.10, deck+.61, .043, .06, .36, cream)
for x in (-4.81, -.04, 4.88):
    box(x, -1.63, deck, .125, .125, story, sand)
for y in (1.1, 2.45):
    box(4.88, y, deck, .125, .125, story, sand)
hedge(-3.56, -1.74, deck, 2, 1)
hedge(3.06, -1.76, deck, 1.3)

plate = "upper"
corrugated(-5.38, -2.06, mid, 10.94, 5.18, .195, light)
z = mid+.195
height = 1.49
gallery(-3.04, -.86, z, 7.33, 3.52, height, 9)
box(-3.35, -1.01, z, .76, 3.75, height, honey)
box(2.36, -.89, z, 1.9, .11, height, dark)
screen(2.28, -1.12, z, height, 13)
box(4.27, 1.21, z, .72, 1.58, height, honey)
box(-5.1, .4, z, 1.75, 2.36, .76, kraft)
for i in range(7):
    box(-5.13, .55+i*.34, z+1.11, 1.97, .14, .1, sand)
for x in (-5.11, -3.4):
    box(x, 2.6, z, .1, .1, 1.18, honey)
    # A pair of posts frames the terrace.
    box(x, -.02, z, .104, .104, 1.24, honey)
    box(x, -.08, z+1.13, .113, 2.78, .11, honey)
rail(-5.2, -1.9, z, 10.57, 4.87)
hedge(-5.1, -1.71, z, 1.86)
hedge(3.51, -1.77, z, 1.53, 1)

plate = "roof"
top = z+height
corrugated(-3.82, -1.6, top, 9.13, 4.7, .19, sand)
z = top+.19
for y in (-1.58, 2.99):
    box(-3.8, y, z, 9.09, .095, .096, light)
for x in (-3.8, 5.19):
    box(x, -1.5, z, .095, 4.56, .096, light)
for i in range(9):
    box(-3.37+i*1.016, -1.43, z, .014, 4.39, .012, honey, 0)
# An inset roof lantern and a square vent.
box(-2.26, .37, z, 3.63, 1.48, .15, honey)
box(-2.14, .47, z+.15, 3.39, 1.28, .015, window)
for i in range(6):
    box(-2.19+i*.679, .45, z+.15, .071, 1.33, .068, light)
for y in (.4, 1.71):
    box(-2.23, y, z+.145, 3.55, .089, .08, sand)
box(3.16, 1.11, z, .9, 1.17, .41, kraft)
box(3.09, 1.04, z+.41, 1.04, 1.31, .08, light)
box(3.22, 1.19, z+.49, .78, 1.01, .012, dark)

# Photographic tabletop lighting. No world pixels are baked behind the card.
scene.world = bpy.data.worlds.new("Skylight")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.81, .88, 1, 1)
scene.world.node_tree.nodes["Background"].inputs[1].default_value = .46


def aim(obj, focus):
    obj.rotation_euler = (Vector(focus)-obj.location).to_track_quat("-Z", "Y").to_euler()


def light_source(name, pos, radius, power, color):
    light = bpy.data.lights.new(name, type="AREA")
    light.shape = "DISK"
    light.size, light.energy, light.color = radius, power, color
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = pos
    aim(obj, (0, 0, 1))


light_source("Key", (-5, -6, 12), 4.8, 2130, (1, .924, .82))
light_source("Fill", (7, -3, 5), 7, 105, (.75, .89, 1))
light_source("Rim", (-1, 7, 8), 5, 720, (1, .94, .89))
camera = bpy.data.cameras.new("Axonometric")
camera.type = "ORTHO"
camera.ortho_scale = 18.2
scene.camera = bpy.data.objects.new("Projection", camera)
scene.collection.objects.link(scene.camera)
target = Vector((0, 0, 2.04))
scene.camera.location = target+Vector((10.7, -18, 8.1))
aim(scene.camera, target)


def render(name):
    scene.render.filepath = str((opts.out / (name+".png")).absolute())
    bpy.ops.render.render(write_still=True)


if opts.proof:
    render("proof")
else:
    for i, name in enumerate(plates):
        for j, objects in enumerate(plates.values()):
            for obj in objects:
                obj.visible_camera = i == j
                obj.hide_render = j != i
        render(name)
        if name != "roof":
            for j, objects in enumerate(plates.values()):
                for obj in objects:
                    obj.hide_render = j < i
            render(name+"-shaded")
