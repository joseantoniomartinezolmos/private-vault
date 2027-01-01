import os
from PIL import Image

def generate_icons():
    logo_path = 'landing/logo.png'
    if not os.path.exists(logo_path):
        raise FileNotFoundError(f"Logo not found at {logo_path}")

    logo = Image.open(logo_path).convert('RGBA')
    bbox = logo.getbbox()
    cropped = logo.crop(bbox)
    c_w, c_h = cropped.size

    def make_icon_transparent(size, fit_ratio=0.90):
        canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        target_h = int(size * fit_ratio)
        target_w = int(c_w * (target_h / c_h))
        if target_w > int(size * fit_ratio):
            target_w = int(size * fit_ratio)
            target_h = int(c_h * (target_w / c_w))
        
        resized = cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)
        offset_x = (size - target_w) // 2
        offset_y = (size - target_h) // 2
        canvas.paste(resized, (offset_x, offset_y), resized)
        return canvas

    # 1. Apple Touch Icon (180x180) with transparent PNG logo
    apple_180 = make_icon_transparent(180, fit_ratio=0.92)
    
    # 2. PWA Icon 192 (192x192) transparent
    pwa_192 = make_icon_transparent(192, fit_ratio=0.92)

    # 3. PWA Icon 512 (512x512) transparent
    pwa_512 = make_icon_transparent(512, fit_ratio=0.92)

    # 4. Favicon sizes (16, 32, 48, 64, 128) transparent
    fav_16 = make_icon_transparent(16, fit_ratio=0.92)
    fav_32 = make_icon_transparent(32, fit_ratio=0.92)
    fav_48 = make_icon_transparent(48, fit_ratio=0.92)
    fav_64 = make_icon_transparent(64, fit_ratio=0.92)
    fav_128 = make_icon_transparent(128, fit_ratio=0.92)

    # Output paths
    targets = [
        ('frontend/public/apple-touch-icon.png', apple_180),
        ('frontend/public/apple-touch-icon-precomposed.png', apple_180),
        ('frontend/public/icons/apple-touch-icon.png', apple_180),
        ('frontend/public/icons/apple-touch-icon-precomposed.png', apple_180),
        ('frontend/public/icon-192.png', pwa_192),
        ('frontend/public/icons/icon-192.png', pwa_192),
        ('frontend/public/icon-512.png', pwa_512),
        ('frontend/public/icons/icon-512.png', pwa_512),
        ('frontend/public/favicon.png', fav_128),
        ('frontend/public/favicon-32x32.png', fav_32),
        ('frontend/public/favicon-16x16.png', fav_16),
        ('landing/apple-touch-icon.png', apple_180),
        ('landing/apple-touch-icon-precomposed.png', apple_180),
        ('landing/favicon.png', fav_128),
        ('landing/favicon-32x32.png', fav_32),
        ('landing/favicon-16x16.png', fav_16),
    ]

    for path, img in targets:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        img.save(path, format='PNG', optimize=True)
        print(f"Saved: {path} ({img.size})")

    # Save multi-size favicon.ico with transparent layers
    for ico_path in ['frontend/public/favicon.ico', 'landing/favicon.ico']:
        os.makedirs(os.path.dirname(ico_path), exist_ok=True)
        fav_128.save(
            ico_path,
            format='ICO',
            sizes=[(16, 16), (32, 32), (48, 48), (64, 64)],
            append_images=[fav_16, fav_32, fav_48, fav_64]
        )
        print(f"Saved multi-resolution ICO: {ico_path}")

    # Tauri icons
    tauri_sizes = [
        ('src-tauri/icons/32x32.png', 32),
        ('src-tauri/icons/64x64.png', 64),
        ('src-tauri/icons/128x128.png', 128),
        ('src-tauri/icons/128x128@2x.png', 256),
        ('src-tauri/icons/icon.png', 512),
        ('src-tauri/icons/Square30x30Logo.png', 30),
        ('src-tauri/icons/Square44x44Logo.png', 44),
        ('src-tauri/icons/Square71x71Logo.png', 71),
        ('src-tauri/icons/Square89x89Logo.png', 89),
        ('src-tauri/icons/Square107x107Logo.png', 107),
        ('src-tauri/icons/Square142x142Logo.png', 142),
        ('src-tauri/icons/Square150x150Logo.png', 150),
        ('src-tauri/icons/Square284x284Logo.png', 284),
        ('src-tauri/icons/Square310x310Logo.png', 310),
        ('src-tauri/icons/StoreLogo.png', 50),
    ]
    for path, sz in tauri_sizes:
        if os.path.exists(os.path.dirname(path)):
            ic = make_icon_transparent(sz, fit_ratio=0.90)
            ic.save(path, format='PNG', optimize=True)
            print(f"Saved Tauri: {path} ({sz}x{sz})")

    # ICO for Windows
    ico_img = make_icon_transparent(256, fit_ratio=0.90)
    ico_img.save('src-tauri/icons/icon.ico', format='ICO', sizes=[(16,16), (32,32), (48,48), (64,64), (128,128), (256,256)])
    ico_img.save('frontend/public/favicon.ico', format='ICO', sizes=[(16,16), (32,32), (48,48)])
    print("Saved icon.ico and favicon.ico")

if __name__ == '__main__':
    generate_icons()
