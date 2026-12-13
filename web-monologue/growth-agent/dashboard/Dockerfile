FROM node:24-alpine
WORKDIR /app
COPY server.mjs index.html app.js style.css ./
COPY guide.html guide.css guide.js ./
USER node
EXPOSE 8080
CMD ["node","server.mjs"]
