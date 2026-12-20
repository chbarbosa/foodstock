function handler(event) {
    var request = event.request;
    if ((request.method === 'GET' || request.method === 'HEAD') &&
        request.uri.indexOf('.') === -1) {
        request.uri = '/index.html';
    }
    return request;
}
