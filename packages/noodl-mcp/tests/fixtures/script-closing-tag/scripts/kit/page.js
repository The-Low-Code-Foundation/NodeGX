// A script file whose first line is a comment, holding a multi-line string
// that writes a whole HTML page, so it carries a closing </script> tag.

exports.page = `<!DOCTYPE html>
<html>
  <body>
    <script>(function () { document.title = 'offline'; })();</script>
    <!-- a comment, too -->
  </body>
</html>`;

exports.hello = function (name) {
  return 'Hello from the script file, ' + name + '!';
};
