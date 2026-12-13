FROM nginx:latest

COPY nginx-default.conf /etc/nginx/conf.d/default.conf
RUN echo healthy > /usr/share/nginx/html/health
COPY scratch3 /usr/share/nginx/html
