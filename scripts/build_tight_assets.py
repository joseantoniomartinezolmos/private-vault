import os
import base64
import io
from PIL import Image

def build_all_assets():
    # Source logo
    src_logo_path = 'landing/logo.png'
    raw_logo = Image.open(src_logo_path).convert('RGBA')
    
    # Get tight crop
    bbox = raw_logo.getbbox()
    cropped = raw_logo.crop(bbox)
    c_w, c_h = cropped.size
    print(f"Original: {raw_logo.size}, Bbox: {bbox}, Cropped: {cropped.size}")
    
    # Helper to generate square canvas with fit_ratio
    def create_fitted(size, fit_ratio=0.94):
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

    # Generate key sizes
    img_16 = create_fitted(16, 0.96)
    img_32 = create_fitted(32, 0.95)
    img_48 = create_fitted(48, 0.95)
    img_64 = create_fitted(64, 0.94)
    img_128 = create_fitted(128, 0.94)
    img_180 = create_fitted(180, 0.94)
    img_192 = create_fitted(192, 0.94)
    img_256 = create_fitted(256, 0.94)
    img_512 = create_fitted(512, 0.94)
    img_1024 = create_fitted(1024, 0.94)

    # Valid SVG generator
    buffered = io.BytesIO()
    img_512.save(buffered, format="PNG", optimize=True)
    b64_png = base64.b64encode(buffered.getvalue()).decode('ascii')
    
    svg_content = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%">
  <image href="data:image/png;base64,{b64_png}" width="512" height="512" preserveAspectRatio="xMidYMid meet"/>
</svg>'''

    # Targets to save
    # 1. Landing directory
    img_1024.save('landing/logo.png', format='PNG', optimize=True)
    img_16.save('landing/favicon-16x16.png', format='PNG', optimize=True)
    img_32.save('landing/favicon-32x32.png', format='PNG', optimize=True)
    img_128.save('landing/favicon.png', format='PNG', optimize=True)
    img_180.save('landing/apple-touch-icon.png', format='PNG', optimize=True)
    img_180.save('landing/apple-touch-icon-precomposed.png', format='PNG', optimize=True)
    with open('landing/favicon.svg', 'w', encoding='utf-8') as f:
        f.write(svg_content)
    img_128.save(
        'landing/favicon.ico',
        format='ICO',
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64)],
        append_images=[img_16, img_32, img_48, img_64]
    )

    # 2. Frontend public directory
    img_1024.save('frontend/public/logo.png', format='PNG', optimize=True)
    img_16.save('frontend/public/favicon-16x16.png', format='PNG', optimize=True)
    img_32.save('frontend/public/favicon-32x32.png', format='PNG', optimize=True)
    img_128.save('frontend/public/favicon.png', format='PNG', optimize=True)
    img_180.save('frontend/public/apple-touch-icon.png', format='PNG', optimize=True)
    img_180.save('frontend/public/apple-touch-icon-precomposed.png', format='PNG', optimize=True)
    img_192.save('frontend/public/icon-192.png', format='PNG', optimize=True)
    img_512.save('frontend/public/icon-512.png', format='PNG', optimize=True)
    if os.path.exists('frontend/public/icons'):
        img_180.save('frontend/public/icons/apple-touch-icon.png', format='PNG', optimize=True)
        img_180.save('frontend/public/icons/apple-touch-icon-precomposed.png', format='PNG', optimize=True)
        img_192.save('frontend/public/icons/icon-192.png', format='PNG', optimize=True)
        img_512.save('frontend/public/icons/icon-512.png', format='PNG', optimize=True)
    with open('frontend/public/favicon.svg', 'w', encoding='utf-8') as f:
        f.write(svg_content)
    img_128.save(
        'frontend/public/favicon.ico',
        format='ICO',
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64)],
        append_images=[img_16, img_32, img_48, img_64]
    )

    # 3. Frontend src/assets/logo.png
    img_1024.save('frontend/src/assets/logo.png', format='PNG', optimize=True)

    print("Successfully built and synchronized all logos and favicons across landing and frontend!")

if __name__ == '__main__':
    build_all_assets()
