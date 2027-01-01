FROM nginx:1.27-alpine
RUN sed -i 's/worker_processes  auto;/worker_processes  1;/' /etc/nginx/nginx.conf \
    && rm -f /etc/nginx/conf.d/default.conf
# Copiar solo los assets estáticos necesarios (incluyendo fuentes locales sin fugas a Google Fonts)
COPY index.html logo.png favicon.png favicon.ico favicon.svg favicon-16x16.png favicon-32x32.png apple-touch-icon.png apple-touch-icon-precomposed.png /usr/share/nginx/html/
COPY fonts/ /usr/share/nginx/html/fonts/
COPY downloads/ /usr/share/nginx/html/downloads/
COPY landing-nginx.conf /etc/nginx/conf.d/default.conf
RUN find /usr/share/nginx/html -type d -exec chmod 755 {} + \
    && find /usr/share/nginx/html -type f -exec chmod 644 {} +
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
