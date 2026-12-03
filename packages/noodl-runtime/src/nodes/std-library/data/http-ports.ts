/**
 * The HTTP Request's ports, as its parameters make them — P115-HST004-BUNDLEDROPS.
 *
 * Moved out of `httpnode.ts`'s `updatePorts` unchanged, so that something with no running viewer can ask the same
 * question the node's `setup()` answers over `sendDynamicPorts`. Its reader is the editor's cloud adapter
 * (`noodl-editor/src/editor/src/models/nodelibrary/cloudDynamicPorts.ts`, `httpPortsForNode`): a cloud function has no
 * runtime client, so without it an HTTP Request in one had no `body-*`, `header-*`, `query-*`, `path-*` or `auth-*`
 * ports, `exportComponent` called every wire into them broken, and the deployed function sent its request without them.
 *
 * Pure: no imports but a type, nothing sent. `httpnode.ts` sends what this returns.
 */

import type { RuntimeDiscoveredPort } from '@noodl/types';

export function httpRequestPorts(parameters: Record<string, unknown>): RuntimeDiscoveredPort[] {
  const ports: RuntimeDiscoveredPort[] = [];

  // Parse URL for path parameters: /users/{userId} → userId port
  if (parameters.url) {
    const pathParams = (parameters.url as string).match(/\{([A-Za-z0-9_]+)\}/g) || [];
    const uniqueParams = [...new Set(pathParams.map((p) => p.replace(/[{}]/g, '')))];

    for (const name of uniqueParams) {
      ports.push({
        name: 'path-' + name,
        displayName: name,
        type: 'string',
        plug: 'input',
        group: 'Path Parameters',
        description:
          'undefined or null leaves the {' +
          name +
          '} placeholder in the URL literally, unreplaced — a path segment cannot be empty.'
      });
    }
  }

  // Headers configuration - comma-separated list
  ports.push({
    name: 'headers',
    displayName: 'Headers',
    type: { name: 'stringlist', allowEditOnly: true },
    plug: 'input',
    group: 'Headers',
    description: 'Names the request headers to send; each name listed here gets its own value input'
  });

  // Generate input ports for each header
  if (parameters.headers) {
    const headerList = (parameters.headers as string)
      .split(',')
      .map((h) => h.trim())
      .filter(Boolean);
    for (const header of headerList) {
      ports.push({
        name: 'header-' + header,
        displayName: header,
        type: 'string',
        plug: 'input',
        group: 'Headers',
        description: 'undefined or null omits this header — an HTTP header has no way to carry null.'
      });
    }
  }

  // Query parameters configuration - comma-separated list
  ports.push({
    name: 'queryParams',
    displayName: 'Query Parameters',
    type: { name: 'stringlist', allowEditOnly: true },
    plug: 'input',
    group: 'Query Parameters',
    description: 'Names the query-string parameters to append to the URL; each name listed here gets its own value input'
  });

  // Generate input ports for each query param
  if (parameters.queryParams) {
    const queryList = (parameters.queryParams as string)
      .split(',')
      .map((q) => q.trim())
      .filter(Boolean);
    for (const param of queryList) {
      ports.push({
        name: 'query-' + param,
        displayName: param,
        type: 'string',
        plug: 'input',
        group: 'Query Parameters',
        description:
          "undefined, null or '' omits this query parameter — a query string has no way to carry null."
      });
    }
  }

  // Method selector as dynamic port (so we can track parameter changes properly)
  ports.push({
    name: 'method',
    displayName: 'Method',
    type: {
      name: 'enum',
      enums: [
        { label: 'GET', value: 'GET' },
        { label: 'POST', value: 'POST' },
        { label: 'PUT', value: 'PUT' },
        { label: 'PATCH', value: 'PATCH' },
        { label: 'DELETE', value: 'DELETE' },
        { label: 'HEAD', value: 'HEAD' },
        { label: 'OPTIONS', value: 'OPTIONS' }
      ],
      allowEditOnly: true
    },
    default: 'GET',
    plug: 'input',
    group: 'Request',
    description: 'HTTP verb the request is sent with; GET, HEAD and OPTIONS send no body and hide the Body group'
  });

  // Body type selector (only shown for POST/PUT/PATCH)
  const method = (parameters.method as string) || 'GET';
  if (['POST', 'PUT', 'PATCH'].includes(method)) {
    ports.push({
      name: 'bodyType',
      displayName: 'Body Type',
      type: {
        name: 'enum',
        enums: [
          { label: 'JSON', value: 'json' },
          { label: 'Form Data', value: 'form' },
          { label: 'URL Encoded', value: 'urlencoded' },
          { label: 'Raw', value: 'raw' }
        ],
        allowEditOnly: true
      },
      default: 'json',
      plug: 'input',
      group: 'Body',
      description:
        'How the body is encoded, which decides both the Content-Type sent and whether a null field value is kept or omitted'
    });

    // Body fields configuration - comma-separated list
    const bodyType = parameters.bodyType || 'json';
    if (bodyType === 'json' || bodyType === 'form' || bodyType === 'urlencoded') {
      ports.push({
        name: 'bodyFields',
        displayName: 'Body Fields',
        type: { name: 'stringlist', allowEditOnly: true },
        plug: 'input',
        group: 'Body',
        description: 'Names the fields to put in the request body; each name listed here gets its own value and type input'
      });

      // Type options for body fields
      const _types = [
        { label: 'String', value: 'string' },
        { label: 'Number', value: 'number' },
        { label: 'Boolean', value: 'boolean' },
        { label: 'Array', value: 'array' },
        { label: 'Object', value: 'object' },
        { label: 'Any', value: '*' }
      ];

      // Generate type selector and value input ports for each body field
      if (parameters.bodyFields) {
        const fieldList = (parameters.bodyFields as string)
          .split(',')
          .map((f) => f.trim())
          .filter(Boolean);
        for (const field of fieldList) {
          // Get the selected type for this field (default to string)
          const fieldType = (parameters['body-type-' + field] as string) || 'string';

          // Type selector for this field
          ports.push({
            name: 'body-type-' + field,
            displayName: field + ' Type',
            type: {
              name: 'enum',
              enums: _types,
              allowEditOnly: true
            },
            default: 'string',
            plug: 'input',
            group: 'Body',
            description: 'Type the matching value input accepts and is sent as'
          });

          // Value input for this field (type matches selected type)
          ports.push({
            name: 'body-' + field,
            displayName: field,
            type: fieldType,
            plug: 'input',
            group: 'Body',
            // Empty-value contract (dev-docs/reference/EMPTY-VALUE-CONTRACT.md): undefined
            // always abstains and omits the field. What null does depends on the body's
            // encoding — JSON has a native null, so it is kept and sent; Form Data and
            // URL Encoded have no way to represent null, so it is omitted like undefined.
            description:
              bodyType === 'json'
                ? 'undefined omits this field from the JSON body. null is kept and sent as JSON null.'
                : 'undefined or null omits this field — this encoding has no way to carry null.'
          });
        }
      }
    } else if (bodyType === 'raw') {
      // Raw body - use code editor with JSON syntax
      ports.push({
        name: 'body-raw',
        displayName: 'Body',
        type: { name: 'string', allowEditOnly: true, codeeditor: 'json' },
        plug: 'input',
        group: 'Body',
        description: 'Body sent verbatim, with no encoding applied and no Content-Type added for you'
      });
    }
  }

  // Authentication
  ports.push({
    name: 'authType',
    displayName: 'Authentication',
    type: {
      name: 'enum',
      enums: [
        { label: 'None', value: 'none' },
        { label: 'Bearer Token', value: 'bearer' },
        { label: 'Basic Auth', value: 'basic' },
        { label: 'API Key', value: 'apiKey' }
      ],
      allowEditOnly: true
    },
    default: 'none',
    plug: 'input',
    group: 'Authentication',
    description:
      'Credential scheme to apply, which decides which credential inputs appear below; Bearer and Basic set the ' +
      'Authorization header, so leave Authorization out of Headers'
  });

  // Auth-specific inputs
  const authType = parameters.authType || 'none';
  if (authType === 'bearer') {
    ports.push({
      name: 'auth-authToken',
      displayName: 'Token',
      type: 'string',
      plug: 'input',
      group: 'Authentication',
      description: 'Token sent as "Authorization: Bearer …"; leave blank and no Authorization header is sent at all'
    });
  } else if (authType === 'basic') {
    ports.push({
      name: 'auth-authUsername',
      displayName: 'Username',
      type: 'string',
      plug: 'input',
      group: 'Authentication',
      description: 'Half of the Basic credential; no Authorization header is sent unless both this and Password are set'
    });
    ports.push({
      name: 'auth-authPassword',
      displayName: 'Password',
      type: 'string',
      plug: 'input',
      group: 'Authentication',
      description: 'Half of the Basic credential; no Authorization header is sent unless both this and Username are set'
    });
  } else if (authType === 'apiKey') {
    ports.push({
      name: 'auth-authApiKeyName',
      displayName: 'Key Name',
      type: 'string',
      plug: 'input',
      group: 'Authentication',
      description: 'Header or query-parameter name the key is sent under; nothing is sent unless Key Value is set too'
    });
    ports.push({
      name: 'auth-authApiKeyValue',
      displayName: 'Key Value',
      type: 'string',
      plug: 'input',
      group: 'Authentication',
      description: 'The key itself; nothing is sent unless Key Name is set too'
    });
    ports.push({
      name: 'auth-authApiKeyLocation',
      displayName: 'Add To',
      type: {
        name: 'enum',
        enums: [
          { label: 'Header', value: 'header' },
          { label: 'Query Parameter', value: 'query' }
        ]
      },
      default: 'header',
      plug: 'input',
      group: 'Authentication',
      description: 'Whether the API key travels as a request header or as a query-string parameter'
    });
  }

  // Timeout setting
  ports.push({
    name: 'timeout',
    displayName: 'Timeout (ms)',
    type: 'number',
    default: 30000,
    plug: 'input',
    group: 'Request',
    description:
      'Time before the request is abandoned, in milliseconds; abandoning it fires Failure, not Canceled, and 0 or blank means 30000'
  });

  /**
   * FED-001 §3.2 — how to read the body.
   *
   * `auto` is what this node has always done and stays the default, so no existing graph changes.
   * `text` exists because feeds are served as `application/rss+xml`, `text/xml`, `application/xml`
   * and, from some sources, `text/html`, and a `Parse Feed` node downstream needs the bytes the
   * server sent rather than this node's opinion about them.
   */
  ports.push({
    name: 'responseType',
    displayName: 'Response Type',
    type: {
      name: 'enum',
      enums: [
        { label: 'Auto', value: 'auto' },
        { label: 'JSON', value: 'json' },
        { label: 'Text', value: 'text' }
      ],
      allowEditOnly: true
    },
    default: 'auto',
    plug: 'input',
    group: 'Response',
    description:
      'How to read the body. Auto parses JSON when the server says application/json and hands over ' +
      'text otherwise. Text always hands over text, whatever the server claimed — which is what an ' +
      'XML or feed parser downstream needs. JSON always parses, and fires Failure when the body is not JSON'
  });

  /**
   * FED-004 §3.2 — ask the server whether anything changed before it sends a body.
   *
   * Off by default, because it is only correct where the same URL is fetched repeatedly and
   * the graph can handle "nothing arrived". A feed poller is exactly that; a one-shot API call
   * is not, and would gain a `_HttpCache` row it never reads.
   */
  ports.push({
    name: 'conditional',
    displayName: 'Conditional',
    type: 'boolean',
    default: false,
    plug: 'input',
    group: 'Request',
    description:
      'Remembers the ETag and Last-Modified this URL last answered with and sends them back as ' +
      'If-None-Match / If-Modified-Since, so an unchanged source answers 304 with no body and ' +
      'fires Not Modified instead of Done. Only the backend remembers; in a browser the port is ' +
      'ignored and the request is sent as normal'
  });

  // Response mapping - add output names, then specify JSONPath for each
  // User adds output names like: userId, userName, totalCount
  // For each name, we generate a "Path" input and an output port
  ports.push({
    name: 'responseMapping',
    displayName: 'Output Fields',
    type: { name: 'stringlist', allowEditOnly: true },
    plug: 'input',
    group: 'Response Mapping',
    description: 'Names the values to pull out of the response; each name listed here gets a Path input and an output port'
  });

  // Signal inputs - MUST be in dynamic ports for editor to show them
  ports.push({
    name: 'fetch',
    displayName: 'Fetch',
    type: 'signal',
    plug: 'input',
    group: 'Actions',
    description: 'Sends the request using the values currently on the inputs'
  });

  ports.push({
    name: 'cancel',
    displayName: 'Cancel',
    type: 'signal',
    plug: 'input',
    group: 'Actions',
    description: 'Abandons a request that is still in flight, which answers on Canceled rather than Failure'
  });

  // URL input - also needs to be in dynamic ports
  ports.push({
    name: 'url',
    displayName: 'URL',
    type: 'string',
    plug: 'input',
    group: 'Request',
    description:
      'Address the request is sent to; any {name} in it becomes a Path Parameter input, and leaving it blank fails the request rather than sending one'
  });

  // Generate path input ports and output ports for each response mapping
  if (parameters.responseMapping && typeof parameters.responseMapping === 'string') {
    const outputNames = (parameters.responseMapping as string)
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);

    for (const name of outputNames) {
      // Path input port for specifying JSONPath (e.g., $.data.id)
      ports.push({
        name: 'mapping-path-' + name,
        displayName: name + ' Path',
        type: 'string',
        default: '$',
        plug: 'input',
        group: 'Response Mapping',
        description:
          'Where to read this value from in the response, as $.a.b or $.items[0].c; $ is the whole body, and a path that matches nothing yields no value'
      });

      // Output port for the extracted value
      ports.push({
        name: 'out-' + name,
        displayName: name,
        type: '*',
        plug: 'output',
        group: 'Response',
        description: 'Value read out of the response at ' + name + ' Path, refreshed on every answer'
      });
    }
  }

  // Standard outputs
  ports.push({
    name: 'response',
    displayName: 'Response',
    type: '*',
    plug: 'output',
    group: 'Response',
    description:
      'Body the server sent, parsed as JSON when it said so and as text otherwise; it keeps the previous body when a request never reached the server'
  });

  ports.push({
    name: 'statusCode',
    displayName: 'Status Code',
    type: 'number',
    plug: 'output',
    group: 'Response',
    description:
      'HTTP status the server answered with; it keeps the previous status when a request timed out or never reached the server'
  });

  ports.push({
    name: 'responseHeaders',
    displayName: 'Response Headers',
    type: 'object',
    plug: 'output',
    group: 'Response',
    description: 'Every header the server returned, keyed by lower-cased header name'
  });

  /*
   * ⚠️ **`success` is deliberately absent, and its absence is load-bearing.**
   *
   * This list is a *second* declaration of the node's outputs, published over
   * `sendDynamicPorts` because almost every input here is minted from configuration. It was
   * written before ERG-001 renamed this node's 2xx outcome from `success` to `done`, and it
   * kept the old name for a release — appended beside `Done` rather than colliding with it,
   * because `NodeGraphNode.getPorts` only replaces a *static* port of the same name and plug
   * (`portOverrides.ts`) and `success` had no static counterpart.
   *
   * 🔴 So the editor drew a `Success` output that nothing could ever fire. `reportOutcome`
   * sends `done`, and a wire from `Success` ran nothing — which is the one kind of defect an
   * author cannot see, because the wire is *there*.
   *
   * The rule this leaves behind: **every signal output published here must be one the node
   * type declares**, since that is what `reportOutcome` gates on. `test/nodes/
   * http-outcome-ports.test.ts` asserts the set, not the name.
   */
  ports.push({
    name: 'failure',
    displayName: 'Failure',
    type: 'signal',
    plug: 'output',
    group: 'Events',
    description:
      'Fires when the request could not be completed — no URL, a network error, a timeout, an unparseable body, or a non-2xx status — after the reason has been put on Error'
  });

  ports.push({
    name: 'canceled',
    displayName: 'Canceled',
    type: 'signal',
    plug: 'output',
    group: 'Events',
    description: 'Fires only when Cancel abandoned a request in flight; a timeout answers on Failure instead'
  });

  /**
   * FED-004 §3.2. Declared as a static output above as well — which is the rule the `success`
   * scar left behind: **every signal output published here must be one the node type declares**,
   * because `reportOutcome` and `sendSignalOnOutput` gate on the type's declaration and a port
   * that exists only in this list draws a wire nothing can ever fire.
   */
  ports.push({
    name: 'notModified',
    displayName: 'Not Modified',
    type: 'signal',
    plug: 'output',
    group: 'Events',
    description:
      'Fires when Conditional is on and the server answered 304 — nothing has changed, Response ' +
      'still holds the previous body, and the invocation reports Unchanged'
  });

  ports.push({
    name: 'error',
    displayName: 'Error',
    type: 'string',
    plug: 'output',
    group: 'Events',
    description: 'What went wrong with the last request, in one sentence; unchanged when a request succeeds'
  });

  return ports;
}
