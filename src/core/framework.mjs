// Functions that nobody in the codebase calls, because a framework, the language or a config file does.
// Everything here is read from labels, parent types, imports and config files. Nothing is guessed from a name alone, unless it says so.
import { isTestFile } from './langs.mjs';
import { oneLine, literal } from './parser.mjs';

const SPRING = 'https://docs.spring.io/spring-framework/reference/';
const DOCS = {
  mapping: ['Spring: mapping requests', `${SPRING}web/webmvc/mvc-controller/ann-requestmapping.html`], args: ['Spring: what a handler method can take', `${SPRING}web/webmvc/mvc-controller/ann-methods/arguments.html`], model: ['Spring: @ModelAttribute methods', `${SPRING}web/webmvc/mvc-controller/ann-modelattrib-methods.html`], binder: ['Spring: @InitBinder', `${SPRING}web/webmvc/mvc-controller/ann-initbinder.html`], advice: ['Spring: handling exceptions', `${SPRING}web/webmvc/mvc-controller/ann-exceptionhandler.html`], schedule: ['Spring: running tasks on a schedule', `${SPRING}integration/scheduling.html`], bean: ['Spring: the @Bean label', `${SPRING}core/beans/java/bean-annotation.html`], wiring: ['Spring: @Autowired', `${SPRING}core/beans/annotation-config/autowired.html`], life: ['Spring: @PostConstruct and @PreDestroy', `${SPRING}core/beans/annotation-config/postconstruct-and-predestroy-annotations.html`], scan: ['Spring: how it finds classes', `${SPRING}core/beans/classpath-scanning.html`], tx: ['Spring: @Transactional', `${SPRING}data-access/transaction/declarative/annotations.html`], events: ['Spring: events', `${SPRING}core/beans/context-introduction.html`], cache: ['Spring: caching', `${SPRING}integration/cache/annotations.html`], validate: ['Spring: validation', `${SPRING}core/validation/validator.html`],
  kafka: ['Spring for Apache Kafka: @KafkaListener', 'https://docs.spring.io/spring-kafka/reference/kafka/receiving-messages/listener-annotation.html'], jpa: ['Spring Data JPA: query methods', 'https://docs.spring.io/spring-data/jpa/reference/jpa/query-methods.html'],
  flask: ['Flask: routing', 'https://flask.palletsprojects.com/en/stable/quickstart/#routing'], fastapi: ['FastAPI: first steps', 'https://fastapi.tiangolo.com/tutorial/first-steps/'], django: ['Django: writing views', 'https://docs.djangoproject.com/en/stable/topics/http/views/'], click: ['Click: creating a command', 'https://click.palletsprojects.com/en/stable/quickstart/#basic-concepts-creating-a-command'], celery: ['Celery: tasks', 'https://docs.celeryq.dev/en/stable/userguide/tasks.html'], fixture: ['pytest: fixtures', 'https://docs.pytest.org/en/stable/how-to/fixtures.html'], dunder: ['Python: special method names', 'https://docs.python.org/3/reference/datamodel.html#special-method-names'],
  react: ['React: Component', 'https://react.dev/reference/react/Component'], nest: ['NestJS: controllers', 'https://docs.nestjs.com/controllers'], angular: ['Angular: component lifecycle', 'https://angular.dev/guide/components/lifecycle'], express: ['Express: routing', 'https://expressjs.com/en/guide/routing.html'], fastify: ['Fastify: routes', 'https://fastify.dev/docs/latest/Reference/Routes/'], next: ['Next.js: route files', 'https://nextjs.org/docs/app/api-reference/file-conventions/route'], vscode: ['VS Code: activation events', 'https://code.visualstudio.com/api/references/activation-events'],
  http: ['Go: http.Handler', 'https://pkg.go.dev/net/http#Handler'], gotest: ['Go: testing', 'https://pkg.go.dev/testing'], aspnet: ['ASP.NET Core: routing to controller actions', 'https://learn.microsoft.com/en-us/aspnet/core/mvc/controllers/routing'], rails: ['Rails: Action Controller', 'https://guides.rubyonrails.org/action_controller_overview.html'], object: ['Java: Object', 'https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Object.html'],
};
const doc = (k) => DOCS[k] ? { title: DOCS[k][0], url: DOCS[k][1] } : null;

/** Who stands behind a package name. */
const OWNERS = [[/^org\.springframework\.kafka/, 'Spring for Kafka'], [/^org\.springframework/, 'Spring'], [/^(jakarta|javax)\.(servlet|ws)/, 'the web server'], [/^(jakarta|javax)\.(persistence)|^org\.hibernate/, 'the database layer (JPA)'], [/^(jakarta|javax)\.annotation/, 'the framework that manages this class'], [/^(java|javax|jakarta)\./, 'Java'], [/^com\.sterlingcommerce|^com\.ibm\.(sterling|tx)/, 'IBM Sterling'], [/^org\.junit|^org\.testng/, 'the test runner'], [/^android|^androidx/, 'Android'], [/^flask/, 'Flask'], [/^fastapi|^starlette/, 'FastAPI'], [/^django|^rest_framework/, 'Django'], [/^click/, 'Click'], [/^typer/, 'Typer'], [/^celery/, 'Celery'], [/^pytest/, 'pytest'], [/^unittest/, 'the test runner'], [/^react/, 'React'], [/^@nestjs/, 'NestJS'], [/^@angular/, 'Angular'], [/^vue/, 'Vue'], [/^express/, 'Express'], [/^fastify/, 'Fastify'], [/^next/, 'Next.js'], [/^vscode/, 'VS Code'], [/^Microsoft\.AspNetCore/, 'ASP.NET Core'], [/^io\.quarkus/, 'Quarkus'], [/^io\.micronaut/, 'Micronaut'], [/^apscheduler/, 'APScheduler'], [/^mcp|^@modelcontextprotocol/, 'the MCP server']];
const owner = (mod) => mod ? OWNERS.find(([re]) => re.test(mod))?.[1] ?? null : null;

const own = (o, k) => o && Object.hasOwn(o, k) ? o[k] : undefined; // a method named toString is not an entry
const str = (t) => /["'`]([^"'`]*)["'`]/.exec(t ?? '')?.[1] ?? null;
const route = (...p) => `/${p.filter(Boolean).join('/')}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
const VERB = 'Get|Post|Put|Delete|Patch|Head|Options';

/** [label, package it has to come from, what calls the function and when]. c: { args, cls, sym }. */
const LABELS = [
  [new RegExp(`^@(${VERB})Mapping$`), /springframework/, (c, m) => ({ by: 'Spring', when: `a ${m[1].toUpperCase()} request for ${route(c.base('RequestMapping'), str(c.args))} arrives`, how: 'At startup Spring reads the labels on this class and writes down which address belongs to which method. For every request it looks up that list, fills in the inputs and calls the method.', doc: 'mapping', from: 'A browser or another program' })],
  [/^@RequestMapping$/, /springframework/, (c) => ({ by: 'Spring', when: `a request for ${route(c.base('RequestMapping'), str(c.args))} arrives`, how: 'At startup Spring reads the labels and links this address to the method.', doc: 'mapping', from: 'A browser or another program' })],
  [/^@ModelAttribute$/, /springframework/, () => ({ by: 'Spring', when: 'any request reaches this controller, before the method that handles it', how: 'What it returns is put into the model, so the request method and the page can use it.', doc: 'model', from: 'Any request to this controller' })],
  [/^@InitBinder$/, /springframework/, () => ({ by: 'Spring', when: 'form or request values are about to be put into an object for this controller', how: 'It is the place to add checks or forbid fields before the values are filled in.', doc: 'binder', from: 'Any request to this controller' })],
  [/^@ExceptionHandler$/, /springframework/, (c) => ({ by: 'Spring', when: `a request stops with ${/(\w+)(?:\.class|::class)/.exec(c.args)?.[1] ?? 'an error'}`, how: 'Spring catches the error and calls this method to build the answer.', doc: 'advice', from: 'An error in a request' })],
  [/^@Scheduled$/, /springframework/, (c) => ({ by: 'Spring', when: `its schedule is due (${oneLine(c.args.replace(/^\(|\)$/g, ''), 60) || 'see the label'})`, how: 'Spring runs it on a timer, as long as scheduling is switched on with @EnableScheduling. Nobody waits for its result.', doc: 'schedule', from: 'The clock' })],
  [/^@Bean$/, /springframework/, (c) => ({ by: 'Spring', when: 'the program starts and something needs this object', how: `Spring calls it once, keeps what it returns, and hands that to every class that asks for ${c.sym.returns ? `a ${c.sym.returns}` : 'one'}.`, doc: 'bean', from: 'Program start' })],
  [/^@(PostConstruct)$/, null, () => ({ by: 'the framework that manages this class', when: 'the object is built and all its parts are filled in', how: 'It runs once, before anyone uses the object.', doc: 'life', from: 'Program start' })],
  [/^@(PreDestroy)$/, null, () => ({ by: 'the framework that manages this class', when: 'the program shuts down in an orderly way', how: 'It runs once, to clean up. It does not run when the program is killed.', doc: 'life', from: 'Program end' })],
  [/^@(Transactional)?EventListener$/, /springframework/, (c) => ({ by: 'Spring', when: `an event of type ${c.sym.params[0]?.type ?? 'the kind it names'} is published`, how: 'Somewhere else publishEvent(...) is called. Spring passes that event to every listener for its type.', doc: 'events', from: 'publishEvent(...) somewhere else' })],
  [/^@(Kafka|Rabbit|Jms|Sqs)Listener$/, null, (c, m) => ({ by: `Spring for ${m[1]}`, when: `a message arrives${str(c.args) ? ` on ${str(c.args)}` : ''}`, how: 'A background thread waits for messages and calls this method with each one.', doc: m[1] === 'Kafka' ? 'kafka' : null, from: `A ${m[1]} message` })],
  [/^@Query$/, /springframework\.data/, () => ({ by: 'Spring Data', when: 'your code calls it: Spring writes the body from this query', how: 'There is no code here on purpose. Spring makes the method at startup.', doc: 'jpa' })],
  [new RegExp(`^@(${VERB.toUpperCase()})$`), /ws\.rs/, (c, m) => ({ by: 'the web server (JAX-RS)', when: `a ${m[1]} request for ${route(c.base('Path'), str(c.other('Path')))} arrives`, how: 'The server links the address in the @Path labels to this method.', from: 'A browser or another program' })],
  [/^@Tool$/, null, () => ({ by: 'an AI model', when: 'the model decides it needs this tool', how: 'The label puts the method on the list of tools the model can see. The description is what the model goes by.', from: 'An AI model' })],
  [/^@\w+\.(route|get|post|put|delete|patch|websocket|head|options)$/, /^(flask|fastapi|starlette|quart|sanic|bottle|\.)/, (c, m) => { const fast = c.has(/^(fastapi|starlette)/); return { by: fast ? 'FastAPI' : 'Flask', when: `a ${m[1] === 'route' ? (/methods\s*=\s*\[([^\]]*)\]/.exec(c.args)?.[1].replace(/["'\s]/g, '').replace(/,/g, ' or ') || 'GET') : m[1].toUpperCase()} request for ${str(c.args) ?? 'its address'} arrives`, how: `The line ${c.tag.split('(')[0]} registers this function when the file is loaded. ${fast ? 'FastAPI also checks the inputs against their types first.' : 'Parts of the address in <...> become its inputs.'}`, doc: fast ? 'fastapi' : 'flask', from: 'A browser or another program' }; }],
  [/^@(\w+\.)?(command|group)$/, /^(click|typer|\.)/, (c) => ({ by: c.has(/^typer/) ? 'Typer' : 'Click', when: `someone types the command ${str(c.args) ?? c.sym.name.replace(/_/g, '-')} in a terminal`, how: 'The label turns the function into a command. Its options and arguments are filled in from what was typed.', doc: 'click', from: 'A person at a terminal' })],
  [/^@(\w+\.)?(shared_)?task$/, null, () => ({ by: 'a Celery worker', when: 'a job for it is taken from the queue', how: 'Other code calls .delay(...) or .apply_async(...). That only puts a job in the queue; a separate worker process runs the function later.', doc: 'celery', from: 'A job in the queue' })],
  [/^@(pytest\.)?fixture$/, null, (c) => ({ by: 'pytest', when: `a test has an input named ${c.sym.name}`, how: 'pytest matches inputs to fixtures by name, runs the fixture first and passes in what it returns.', doc: 'fixture', from: 'The test run' })],
  [/^@pytest\.mark\.\w+$/, null, () => ({ by: 'pytest', when: 'the tests are run', how: 'pytest finds the function by its name and label. A parametrize label makes it run once for every row.', doc: 'fixture', from: 'The test run' })],
  [/^@(Before|After|BeforeEach|AfterEach|BeforeAll|AfterAll|BeforeClass|AfterClass|BeforeTest|AfterTest|BeforeMethod|AfterMethod)$/, null, (x, m) => ({ by: 'the test runner', when: `${/All$|Class$/.test(m[1]) ? /^B/.test(m[1]) ? 'the first test' : 'the last test' : 'a test'} of this class ${/^B/.test(m[1]) ? 'is about to start' : 'has finished'}`, how: 'It gets things ready for the tests or cleans up behind them. Its label says when.', from: 'The test run' })],
  [/^@receiver$/, /^django/, () => ({ by: 'Django', when: 'the signal it names is sent', how: 'Django keeps a list of receivers for every signal and calls each one.', doc: 'django', from: 'A Django signal' })],
  [/^@(\w+\.)?(tool|resource|prompt)$/, /mcp/, () => ({ by: 'the MCP server', when: 'an AI asks to use it', how: 'The label adds the function to the list of tools the server offers. The AI reads its description to decide.', from: 'An AI model' })],
  [new RegExp(`^@(${VERB})$`), /@nestjs/, (c, m) => ({ by: 'NestJS', when: `a ${m[1].toUpperCase()} request for ${route(c.base('Controller'), str(c.args))} arrives`, how: 'NestJS reads the labels at startup and links the address to this method.', doc: 'nest', from: 'A browser or another program' })],
  [/^@(Cron|Interval)$/, /@nestjs/, (c) => ({ by: 'NestJS', when: `its schedule is due (${oneLine(c.args, 50)})`, how: 'It runs on a timer.', from: 'The clock' })],
  [/^\[?Http(Get|Post|Put|Delete|Patch)$/, null, (c, m) => ({ by: 'ASP.NET Core', when: `a ${m[1].toUpperCase()} request for ${str(c.args) ? route(str(c.base('Route', true)) ?? c.base('Route'), str(c.args)) : 'its address'} arrives`, how: 'ASP.NET reads these labels at startup and links the address to this method.', doc: 'aspnet', from: 'A browser or another program' })],
];

/** Packages whose labels describe code and never call it. */
/** Only a label that sounds like a hook is taken as one. @CanIgnoreReturnValue is not. */
const HOOK = /^(on|before|after|bench|test|handle|listen|subscri|schedul|process|recei|consum|route|get|post|put|delete|command|event|hook|job|task|trigger|callback|incoming|query|mutation|action|step|given|when|then|websocket|message|rpc|activity|workflow)/i;
const QUIET = /^(typing|typing_extensions|contextlib|functools|dataclasses|abc|enum|attrs?|lombok|com\.fasterxml|com\.google\.gson|java\.lang)\b|\b(xml\.bind|persistence|validation|jspecify|jetbrains|nullness)\b/;

/** What well-known labels and types mean, for the popup. */
const WORDS = {
  GetMapping: ['Links a GET request, such as opening a page, to this method.', 'mapping'], PostMapping: ['Links a POST request, such as sending a form, to this method.', 'mapping'], PutMapping: ['Links a PUT request (replace something) to this method.', 'mapping'], DeleteMapping: ['Links a DELETE request to this method.', 'mapping'], PatchMapping: ['Links a PATCH request (change part of something) to this method.', 'mapping'], RequestMapping: ['Links an address to this method. On a class, it is the first part of every address inside.', 'mapping'],
  PathVariable: ['Takes the value from a {part} of the address.', 'args'], RequestParam: ['Takes the value from the ?name=value part of the address, or from a form field.', 'args'], RequestBody: ['Turns the body of the request, usually JSON, into this object.', 'args'], ResponseBody: ['What the method returns is sent back as it is, not used as the name of a page.', 'args'], RequestHeader: ['Takes the value from a header of the request.', 'args'], ModelAttribute: ['An object shared between the request, the method and the page.', 'model'], Valid: ['Checks the object against the rules written on its fields first. The result lands in BindingResult; without one, a failed check stops the request with an error.', 'validate'], Validated: ['Checks the object against the rules written on its fields first.', 'validate'],
  Controller: ['A class whose methods answer web requests, usually with the name of a page.', 'mapping'], RestController: ['A class whose methods answer web requests with data, usually JSON.', 'mapping'], ControllerAdvice: ['Rules that apply to all controllers, such as error handling.', 'advice'], RestControllerAdvice: ['Rules that apply to all controllers, such as error handling.', 'advice'], ExceptionHandler: ['Runs when a request stops with the error it names.', 'advice'], InitBinder: ['Prepares how request values are put into objects.', 'binder'],
  Service: ['Spring creates one object of this class at startup and hands it to whoever needs it.', 'scan'], Component: ['Spring creates one object of this class at startup and hands it to whoever needs it.', 'scan'], Repository: ['Like @Component, for classes that talk to a database. Database errors are also turned into Spring\'s own.', 'scan'], Configuration: ['A class that tells Spring which objects to create.', 'bean'], Bean: ['Spring calls the method once and shares what it returns.', 'bean'], Autowired: ['Spring fills this in with an object it manages.', 'wiring'], Scheduled: ['Runs on a timer.', 'schedule'], Transactional: ['Everything the method does to the database counts together: all of it is kept, or none. By default it is undone only for unchecked errors, and the label does nothing when a method of the same class calls it directly.', 'tx'], Cacheable: ['The result is remembered. The next call with the same inputs skips the method.', 'cache'], CacheEvict: ['Throws remembered results away.', 'cache'], Async: ['Runs on another thread. The caller does not wait.', 'schedule'], PostConstruct: ['Runs once, right after the object is ready.', 'life'], PreDestroy: ['Runs once, when the program shuts down in an orderly way.', 'life'], KafkaListener: ['Called with every message on a Kafka topic.', 'kafka'], EventListener: ['Called when an event of this type is published.', 'events'], Query: ['The database query behind this method.', 'jpa'],
  Model: ['A bag of named values. What you put in can be used by the page.', 'args', /springframework/], ModelAndView: ['The name of a page together with its values.', 'args', /springframework/], BindingResult: ['What went wrong while filling in or checking the input before it. It has to come directly after that input.', 'args', /springframework/], RedirectAttributes: ['Values that survive a redirect to the next page.', 'args', /springframework/], Errors: ['Collects what is wrong with an object.', 'validate', /springframework/], Pageable: ['Which page of results is wanted, and how many per page.', 'jpa', /springframework/],
  Override: ['The method replaces one with the same name from a parent class or interface. Java checks that it really does.', null], Deprecated: ['Old. It still works, but new code should not use it.', null], FunctionalInterface: ['An interface with one method, so a lambda can stand in for it.', null],
  contextmanager: ['Turns the function into something you can use with a with block. The part before yield runs first, the part after it runs at the end.', null], asynccontextmanager: ['Turns the function into something you can use with an async with block. The part before yield runs first, the part after it runs at the end.', null], overload: ['Only tells the type checker about one way to call the function. It never runs.', null], cached_property: ['Worked out once, then remembered.', null], lru_cache: ['Remembers results. The next call with the same inputs skips the function.', null], dataclass: ['Python writes the constructor and comparison for you, from the list of fields.', null], abstractmethod: ['Has to be written by every class below this one.', null],
  fixture: ['Sets something up for tests that name it as an input.', 'fixture'], property: ['Read like a value, without brackets, but it runs code.', 'dunder'], staticmethod: ['Belongs to the class but does not use the object.', null], classmethod: ['Gets the class instead of an object.', null],
};

const SUPER = { // [method, parent type, when it is called]
  doFilterInternal: [/OncePerRequestFilter/, 'every web request passes by, once'], doFilter: [/Filter/, 'every web request passes by'], doGet: [/Servlet/, 'a GET request arrives'], doPost: [/Servlet/, 'a POST request arrives'], service: [/Servlet/, 'any request arrives'], preHandle: [/Interceptor/, 'a request arrives, before the controller'], postHandle: [/Interceptor/, 'the controller is done, before the page is made'], run: [/CommandLineRunner|ApplicationRunner|Runnable|Thread/, 'the program or thread starts'], call: [/Callable/, 'a thread picks up the job'], compare: [/Comparator/, 'things are sorted'], compareTo: [/Comparable/, 'things are sorted'], validate: [/Validator/, 'an object has to be checked'], supports: [/Validator/, 'the framework asks whether this validator fits the object'], contextInitialized: [/ServletContextListener/, 'the web server starts the app'], onCreate: [/Activity|Service|Application|Provider/, 'the screen or service is created'], processData: [/IService|Service/, 'a business process reaches this service'],
  render: [/Component/, 'the component has to be drawn'], componentDidMount: [/Component/, 'the component has appeared on the page'], componentDidUpdate: [/Component/, 'the component was drawn again'], componentWillUnmount: [/Component/, 'the component is about to disappear'], ngOnInit: [/./, 'the component is ready'], ngOnDestroy: [/./, 'the component is about to disappear'], setUp: [/TestCase/, 'a test is about to start'], tearDown: [/TestCase/, 'after each test'], handle: [/BaseCommand/, 'the manage.py command is run'],
};
const DUNDER = { __init__: 'a new object is made', __new__: 'a new object is made', __call__: 'the object is used like a function', __enter__: 'a with block starts', __exit__: 'a with block ends', __aenter__: 'an async with block starts', __aexit__: 'an async with block ends', __iter__: 'a loop goes over the object', __next__: 'a loop asks for the next item', __len__: 'len(...) is used on it', __getitem__: 'something is read with [ ]', __setitem__: 'something is set with [ ]', __contains__: 'in is used on it', __eq__: 'it is compared with ==', __hash__: 'it is used as a key', __repr__: 'it is shown in the console or a log', __str__: 'it is turned into text', __del__: 'it is thrown away', __getattr__: 'a missing attribute is read', __post_init__: 'a dataclass object has just been filled in', __bool__: 'it is tested in an if', __lt__: 'it is compared or sorted' };
const NATIVE = { java: { toString: 'the object is turned into text, often for a log', equals: 'two objects are compared, for example by a list or map', hashCode: 'the object goes into a HashMap or HashSet', close: 'a try (...) block ends' }, go: { ServeHTTP: 'a web request arrives', String: 'it is printed', Error: 'the error is turned into text', MarshalJSON: 'it is turned into JSON', UnmarshalJSON: 'it is read from JSON', init: 'the package is loaded, before main' } };

/** The part of a label before its brackets, and what is inside them. */
const split = (t) => { const m = /^([@#[]*[\w.:]+!?)\s*(\([^]*\))?/.exec(t.trim()); return m ? [m[1], m[2] ?? ''] : [t, '']; };
const bare = (t) => split(t)[0].replace(/^[@#[]+/, '').split(/[.:]+/).pop();

/** f: facts of one function. Gives { caller, words } or null when there is nothing to say. */
export function framework(ws, f) {
  const sym = f.symbol && ws.byId.get(f.symbol.id); if (!sym) return null;
  const file = ws.files.get(f.file), cls = sym.kind === 'class' ? sym : (ws.classes.get(sym.container) ?? []).find((c) => c.file === sym.file) ?? ws.classes.get(sym.container)?.[0], lines = ws.read(sym.file).split('\n');
  const from = (name) => file.imports.find((i) => i.names.some((n) => n.alias === name || n.name === name))?.module ?? (file.imports.find((i) => new RegExp(`(^|[./])${name}$`).test(i.module)))?.module ?? null;
  const has = (re) => file.imports.some((i) => re.test(i.module));
  const seenIn = (re) => !re || has(re);
  // From the function itself first, then upwards: the function before may carry the same label.
  const at = (t) => { const s0 = sym.start ?? 1, order = []; for (let n = s0; n <= Math.min(sym.end, s0 + 12); n++) order.push(n); for (let n = s0 - 1; n >= Math.max(1, s0 - 6); n--) order.push(n); const word = split(t)[0]; return order.find((n) => (lines[n - 1] ?? '').includes(t)) ?? order.find((n) => (lines[n - 1] ?? '').includes(word)) ?? sym.start; };
  const others = (n, id) => [...ws.byId.values()].filter((s) => s.id !== id && s.tags?.some((t) => bare(t) === n));

  let caller = null;
  if (sym.kind !== 'class' && !sym.isTest) {
    for (const tag of sym.tags) {
      const [name, args] = split(tag);
      for (const [re, need, make] of LABELS) {
        const m = re.exec(name); if (!m || !seenIn(need)) continue;
        const base = (k) => str(cls?.tags?.find((t) => bare(t) === k));
        const x = make({ args, tag, sym, cls, has, base, other: (k) => sym.tags.find((t) => bare(t) === k) }, m);
        const like = others(bare(tag), sym.id);
        caller = { ...x, doc: doc(x.doc), sure: true, because: `its label \`${oneLine(tag, 80)}\``, line: at(tag), alike: { n: like.length, label: split(tag)[0], some: like.slice(0, 4).map(place) } };
        break;
      }
      if (caller) break;
    }
    caller ??= byParent() ?? byName() ?? (f.calledByTotal ? null : byPage());
    if (caller && !caller.config) { const w = wired(); if (w) caller.config = w; }
    if (!caller && !f.calledByTotal) { const w = wired(); if (w) caller = /AndroidManifest/.test(w.file) ? (/^on[A-Z]/.test(sym.name) ? { by: 'Android', when: `it is time for ${sym.name}`, how: `The class ${sym.container} is named in the manifest, so Android creates it and calls its on... methods.`, sure: false, because: `${w.file}:${w.line}`, config: w } : null) : /META-INF\/services\//.test(w.file) ? (sym.name === sym.container ? { by: 'Java', when: `a program asks for any ${w.file.split('/').pop().split('.').pop()} it can find`, how: 'Java\'s ServiceLoader reads this file, creates the class named in it and hands it out.', sure: true, because: `${w.file}:${w.line}`, config: w } : null) : { by: owner(w.what) ?? 'the program that reads this file', when: `it loads ${w.file.split('/').pop()}`, how: `The class ${sym.container ?? sym.name} is named in that file, so whatever reads the file can create and call it.`, sure: false, because: `${w.file}:${w.line}`, config: w }; }
    if (!caller && !f.calledByTotal) caller = byOthers();
    // A label from a library Loupe does not know: say what is certain.
    if (!caller && !f.calledByTotal) for (const tag of sym.tags) { if (!/^[@#[]/.test(tag)) continue; const n = bare(tag), mod = from(n) ?? from(split(tag)[0].replace(/^@/, '').split('.')[0]); if (HOOK.test(n) && !own(WORDS, n) && !ws.classes.has(n) && mod && !/^\./.test(mod) && !QUIET.test(mod) && !/\.(setter|getter|deleter)$/.test(split(tag)[0]) && !file.imports.some((i) => i.module === mod && i.target)) { caller = { by: owner(mod) ?? mod.split(/[./]/).slice(0, 3).join('.'), when: 'its label asks for it', how: `The label comes from ${mod}, not from this codebase. Libraries use labels to find the functions they should call.`, sure: false, because: `its label \`${oneLine(tag, 80)}\``, line: at(tag) }; break; } }
  }
  if (sym.isTest && sym.kind !== 'class') caller = { by: 'the test runner', when: 'the tests are run', how: 'Test runners find tests by their label or name and call each one.', sure: true, because: sym.tags[0] ? `its label \`${oneLine(sym.tags[0], 60)}\`` : 'its name', line: sym.start, from: 'The test run' };

  /* The parent class or interface is not in this codebase, so its owner calls the method. */
  /** The type of the unnamed class around the function: `new WebViewClient() { ... }`, or `object : Listener { ... }` in Kotlin. */
  function unnamed() {
    if (!/^(java|kotlin|groovy|csharp|scala|dart|php)$/.test(f.lang)) return null;
    for (let i = sym.start - 2, open = 0, n = 0; i >= Math.max(0, (cls?.start ?? 1) - 1) && n < 1500; i--, n++) {
      const l = lines[i].replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/\/\/.*$/, '');
      if (/^\s*(\*|\/\*)/.test(l)) continue;
      for (let k = l.length - 1; k >= 0; k--) {
        if (l[k] === '}') open++;
        if (l[k] === '{' && open-- === 0) { const m = /\bnew\s+(?:[a-z]\w*\.)*([A-Z][\w.]*)\s*(?:<[^{}]*>)?\s*\([^{}]*\)\s*$/.exec(l.slice(0, k)) ?? /\bobject\s*:\s*(?:[a-z]\w*\.)*([A-Z][\w.]*)[^{}]*$/.exec(l.slice(0, k)); return m ? { name: m[1], line: i + 1 } : null; }
      }
    }
    return null;
  }
  function byParent() {
    const box = unnamed();
    if (box) {
      const leaf = box.name.split('.')[0]; if (ws.classes.has(box.name.split('.').pop())) return null; // our own type: its callers are ours
      const mod = file.imports.find((i) => i.names.some((n) => n.alias === leaf || n.name === leaf) || new RegExp(`(^|[./])${leaf}$`).test(i.module))?.module ?? null;
      return { by: owner(mod) ?? (mod ? mod.split(/[./]/).slice(0, 3).join('.') : f.lang === 'java' ? 'Java or a library' : 'the library behind it'), when: `it needs ${box.name}.${sym.name}`, how: `The function sits in an unnamed \`${box.name}\` that is made on line ${box.line}${mod ? ` and comes from \`${mod}\`` : ''}. That object is handed over, and whoever holds it calls ${sym.name} when the time comes.`, doc: null, sure: !!mod, because: `the unnamed \`${box.name}\` around it`, line: box.line };
    }
    if (!cls || !sym.container) return null;
    const up = [], go = (c, d) => { if (d < 5) for (const p of c?.supers ?? []) { const mine = ws.classes.get(p); if (mine) mine.slice(0, 1).forEach((m) => { if (!hasMethod(p)) go(m, d + 1); }); else up.push({ name: p, file: c.file, via: d ? c.name : null }); } };
    const hasMethod = (k) => (ws.byName.get(sym.name) ?? []).some((m) => m.container === k);
    if (sym.container && (cls.supers ?? []).some((p) => hasMethod(p))) return null; // the parent is ours: its callers are shown
    go(cls, 0);
    if ((cls.supers ?? []).some((p) => ws.classes.has(p)) && !own(SUPER, sym.name) && up.every((u) => !u.via)) return null; // two parents, one of them ours: no telling which one asked for it
    const known = own(SUPER, sym.name), marked = sym.tags.some((t) => bare(t) === 'Override') || /\boverride\b/.test(sym.signature ?? '');
    for (const p of up) {
      if (!/^\w/.test(p.name ?? '') || /^(Any|object|Object|Generic|Protocol|T|Exception)$/.test(p.name)) continue;
      const odd = /\W/.test(p.name); p.name = /^\w+/.exec(p.name)?.[0] ?? p.name; const near = odd && (ws.files.get(p.file)?.imports ?? []).flatMap((i) => i.names.map((n) => n.alias)).filter((a) => a && a.length > 2 && p.name.startsWith(a)).sort((a, b) => b.length - a.length)[0]; if (near && !(ws.files.get(p.file)?.imports ?? []).some((i) => i.names.some((n) => n.alias === p.name))) p.name = near;
      const imps = ws.files.get(p.file)?.imports ?? [], mod = imps.find((i) => i.names.some((n) => n.alias === p.name || n.name === p.name) || new RegExp(`(^|[./])${p.name}$`).test(i.module))?.module ?? null;
      if (/^\.{1,2}(\/|$)/.test(mod ?? '') || mod === '..') continue; // ours, only not found
      const fits = known?.[0].test(p.name); if (!fits && !(marked && up.length === 1)) continue;
      const who = owner(mod) ?? (mod ? mod.split(/[./]/).slice(0, 3).join('.') : f.lang === 'java' ? 'Java or a library' : 'the library behind it');
      if (own(NATIVE[f.lang], sym.name) && !fits) return null;
      return { by: who, when: fits ? known[1] : `it needs ${p.name}.${sym.name}`, how: `${cls.name}${p.via ? ` (through ${p.via})` : ''} is a kind of \`${p.name}\`, which comes from ${mod ? `\`${mod}\`` : 'outside this codebase'}. Code out there only knows ${p.name}. It calls ${sym.name} on it and ends up here.`, doc: /Validator/.test(p.name) && /spring/.test(mod ?? '') ? doc('validate') : /Component/.test(p.name) ? doc('react') : /^ng/.test(sym.name) ? doc('angular') : null, sure: !!mod, because: `its parent type \`${p.name}\``, line: cls.start };
    }
    return null;
  }
  /* Names the language itself or a framework looks for. */
  function byName() {
    const n = sym.name, lang = f.lang;
    if (n === 'main' && (/^(go|c|cpp|rust|kotlin|dart)$/.test(lang) && !sym.container || lang === 'java' && /static/.test(sym.signature ?? '')) || /^Main$/.test(n) && lang === 'csharp') return { by: 'the operating system', when: 'the program is started', how: 'This is where the program begins. What it was started with comes in as arguments.', sure: true, because: 'its name', line: sym.start, from: 'Program start' };
    if (lang === 'python' && own(DUNDER, n)) return { by: 'Python', when: DUNDER[n], how: `Names with two underscores on each side are hooks of the language. You do not write ${n}(...) yourself.`, doc: doc('dunder'), sure: true, because: 'its name', line: sym.start };
    const nat = own(NATIVE[lang], n); if (nat && (sym.container || n === 'init')) return { by: lang === 'java' ? 'Java' : n === 'ServeHTTP' ? 'Go\'s web server' : 'Go', when: nat, how: 'The language and its libraries look for a method with exactly this name.', doc: doc(n === 'ServeHTTP' ? 'http' : lang === 'java' && n !== 'close' ? 'object' : ''), sure: true, because: 'its name', line: sym.start };
    if (lang === 'go' && /_test\.go$/.test(f.file) && /^(Test|Benchmark|Fuzz|Example)/.test(n)) return { by: 'go test', when: n.startsWith('Benchmark') ? 'speed is measured with go test -bench' : 'the tests are run', how: 'Go looks in files ending in _test.go for functions whose name starts with Test, Benchmark, Fuzz or Example.', doc: doc('gotest'), sure: true, because: 'its name', line: sym.start, from: 'The test run' };
    const made = sym.container && (n === sym.container || n === 'constructor') && (cls?.tags ?? []).find((t) => /^@(RestController|Controller|Service|Component|Repository|Configuration|SpringBootApplication|Injectable|Path|ApplicationScoped|Singleton)\b/.test(t));
    if (made) { const w = has(/springframework/) ? 'Spring' : owner(from(bare(made))) ?? 'the framework'; return { by: w, when: `the app starts and it creates the one ${sym.container} object`, how: `${split(made)[0]} on the class asks for this. ${sym.params?.length ? `It looks up an object for each input (${sym.params.slice(0, 4).map((p) => p.type || p.name).join(', ')}) and passes them in.` : 'It needs nothing to be passed in.'}`, doc: w === 'Spring' ? doc(sym.params?.length ? 'autowired' : 'scan') : null, sure: true, because: `the label \`${oneLine(made, 60)}\` on its class`, line: cls.start, from: 'The app starts' }; }
    if (/^(activate|deactivate)$/.test(n) && has(/^vscode$/)) return { by: 'VS Code', when: n === 'activate' ? 'the extension is needed for the first time' : 'the extension is switched off', how: 'package.json names this file as the extension, and VS Code calls these two functions by name.', doc: doc('vscode'), sure: true, because: 'its name', line: sym.start, from: 'VS Code starts' };
    const next = /(^|\/)app\/(.*\/)?route\.[jt]sx?$/.exec(f.file); if (next && /^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)$/.test(n)) return { by: 'Next.js', when: `a ${n} request for ${route((next[2] ?? '').replace(/\([^)]*\)\//g, ''))} arrives`, how: 'In Next.js the folder is the address, and the name of the function is the kind of request.', doc: doc('next'), sure: true, because: 'its file and name', line: sym.start, from: 'A browser or another program' };
    if (/^(ruby)$/.test(lang) && (/(^|\/)app\/controllers\//.test(f.file) || (cls?.supers ?? []).some((p) => /ApplicationController|ActionController/.test(p))) && /Controller$/.test(sym.container ?? '') && !f.calledByTotal) return { by: 'Rails', when: `a request is routed to ${sym.container.replace(/Controller$/, '').toLowerCase()}#${n}`, how: 'config/routes.rb links addresses to controller methods.', doc: doc('rails'), sure: false, because: 'its class name', line: sym.start, from: 'A browser or another program' };
    if (/^[A-Z]/.test(n) && /^(tsx|javascript|typescript)$/.test(lang) && !sym.container && has(/^react/) && /<\w|jsx|createElement/.test(lines.slice(sym.start - 1, sym.end).join('\n'))) return { by: 'React', when: `<${n} /> is on the page and has to be drawn, or drawn again`, how: 'React calls the function each time its inputs or state change, so it can run many times. It should only describe what to show.', doc: { title: 'React: components', url: 'https://react.dev/learn/your-first-component' }, sure: !f.calledByTotal ? false : true, because: 'it returns what to show, and its name starts with a capital', line: sym.start };
    return null;
  }
  /** A getter or setter whose value a page shows or fills in: ${owner.address} */
  function byPage() {
    const prop = /^(?:get|set|is)([A-Z]\w*)$/.exec(sym.name)?.[1]; if (!prop || !sym.container || !/^(java|kotlin|csharp|groovy)$/.test(f.lang)) return null;
    const name = prop[0].toLowerCase() + prop.slice(1), re = new RegExp(`[$*#@]\\{[^}\\n]*\\b${name}\\b`);
    for (const p of ws.allFiles) if (/\.(html?|jspx?|ftlh?|vm|xhtml|mustache|hbs)$/.test(p)) { let t; try { t = ws.read(p); } catch { continue; } const m = re.exec(t); if (m) { const line = t.slice(0, m.index).split('\n').length; return { by: 'a page template', when: `${p.split('/').pop()} shows or fills in ${name}`, how: `Pages write only the name, ${name}, and the template engine turns that into ${sym.name}. Loupe matched it by name, so check that the page means this class.`, sure: false, because: `${p}:${line}`, config: { file: p, line, text: oneLine(t.split('\n')[line - 1].trim(), 110) } }; } }
    return null;
  }
  /** Part of what a library offers to other projects. */
  function byOthers() {
    const n = sym.name, text = lines[sym.start - 1] ?? ''; let why = null;
    if (/^(_|#)/.test(n) || sym.hidden) return null;
    if (f.lang === 'go' && /^[A-Z]/.test(n) && (!sym.container || /^[A-Z]/.test(sym.container)) && !/^\s*package\s+main\b/m.test(lines.slice(0, 40).join('\n')) && !/_test\.go$/.test(f.file)) why = 'its name starts with a capital, which makes it public in Go';
    if (f.lang === 'python') { const root = f.file.split('/').slice(0, -1); for (let k = root.length; k > 0 && !why; k--) { const p = `${root.slice(0, k).join('/')}/__init__.py`; if (ws.files.has(p) && new RegExp(`\\b${sym.container ?? n}\\b`).test(ws.read(p))) why = `\`${sym.container ?? n}\` is offered in ${p}`; } }
    if (/^(javascript|typescript|tsx)$/.test(f.lang) && /^\s*export\b/.test(cls && cls !== sym ? lines[cls.start - 1] ?? '' : text) && ws.allFiles.includes('package.json')) { try { const j = JSON.parse(ws.read('package.json')); if (!j.private && (j.main || j.exports || j.module)) why = 'it is exported from a published package'; } catch { /* not readable */ } }
    if (!why && /^(java|kotlin|csharp)$/.test(f.lang) && sym.container && /\bpublic\b/.test(text) && /\bpublic\b/.test(lines[(cls?.start ?? 1) - 1] ?? '') && !(ws.byName.get('main') ?? ws.byName.get('Main') ?? []).some((m) => !m.isTest)) why = 'it is public, and this codebase has no program start of its own';
    return why && { by: 'other projects', when: 'someone who installed this library uses it', how: 'It is part of what this library offers to the outside, so its callers are in other people\'s code. Changing its inputs or result can break them.', sure: false, because: why, line: sym.start };
  }
  /** The class or function by its full name in a settings file: web.xml, spring.factories, plugin.xml, pyproject.toml. */
  function wired() {
    if (/^(get|set|is)[A-Z]/.test(sym.name) || /\b(private|protected)\b/.test(sym.signature ?? '') || /^_/.test(sym.name)) return null;
    const pack = /^\s*package\s+([\w.]+)\s*;?\s*$/m.exec(lines.slice(0, 80).join('\n'))?.[1], keys = [];
    if (pack && f.lang !== 'go' && sym.container) keys.push(`${pack}.${sym.container}`);
    if (f.lang === 'python') { const mod = f.file.replace(/^(src|lib)\//, '').replace(/(\/__init__)?\.py$/, '').replaceAll('/', '.'); keys.push(`${mod}:${sym.container ?? sym.name}`); if (mod.includes('.')) keys.push(`${mod}.${sym.container ?? sym.name}`); }
    if (keys.length) for (const p of ws.allFiles) {
      if (!/\.(xml|properties|factories|imports|ya?ml|json|toml|cfg|ini|conf|bpml)$|META-INF\/services\//.test(p) || /(^|\/)(\.github|docs?|node_modules|dist|build|target)\/|(^|\/)(package-lock\.json|mkdocs\.ya?ml|pom\.xml|[\w-]*(pmd|checkstyle|spotbugs|findbugs|ruleset|exclude|suppress|japicmp)[\w-]*\.\w+)$/i.test(p)) continue;
      let t; try { t = ws.read(p); } catch { continue; } if (t.length > 400_000) continue;
      const key = keys.find((k) => { const i = t.indexOf(k); return i >= 0 && !/[\w.]/.test(t[i + k.length] ?? '') && !/[\w.]/.test(t[i - 1] ?? ''); }); if (!key) continue;
      const line = t.slice(0, t.indexOf(key) + 1).split('\n').length; return { file: p, line, text: oneLine(t.split('\n')[line - 1].trim(), 110), what: null };
    }
    return null;
  }

  /* The labels and library types on the function, one card each. */
  const words = [], put = (name, tag, line, on) => {
    const n = bare(name); if (words.some((w) => w.key === n)) return;
    const k = own(WORDS, n), mod = from(n) ?? from(split(name)[0].replace(/^[@[]+/, '').split('.')[0]), local = [...(ws.classes.get(n) ?? []), ...(ws.byName.get(n) ?? [])].find((s) => s.kind === 'class' || tag);
    if (k && k[2] && !k[2].test(mod ?? '')) return;
    if (!k && !tag) return;
    if (local && !mod?.match(/^(org|com)\.(spring|fasterxml)/) && !k) { words.push({ key: n, name: split(name)[0], line, on, text: 'A label made in this codebase.', here: place(local), from: null, doc: null, alike: others(n, sym.id).length }); return; }
    const like = tag ? others(n, sym.id) : [];
    words.push({ key: n, name: split(name)[0], line, on, text: k?.[0] ?? null, from: mod, by: owner(mod), doc: k?.[1] ? doc(k[1]) : null, alike: like.length, some: like.slice(0, 4).map(place), used: tag ? oneLine(name, 100) : null });
  };
  for (const t of sym.tags) put(t, true, at(t), sym.kind === 'class' ? 'the class' : 'the function');
  if (sym.kind !== 'class') for (const t of cls?.tags ?? []) put(t, true, cls.start, `the class ${cls.name}`);
  for (const m of (sym.signature ?? '').matchAll(/@(\w+)(\([^()]*\))?/g)) put(m[0], true, sym.start, 'an input');
  for (const p of sym.params ?? []) { const t = /^\w+/.exec(p.type ?? '')?.[0]; if (t && own(WORDS, t)) put(t, false, sym.start, `the input ${p.name}`); }
  if (!caller && !words.length) return null;
  return { caller, words: words.slice(0, 14) };
}
const place = (s) => ({ name: s.container && s.container !== s.name ? `${s.container}.${s.name}` : s.name, file: s.file, line: s.start });

const ASKS = /\b(get|post|put|delete|patch|head|options)\w*\s*\(\s*(?:[\w.]+\s*,\s*)?[furb]{0,2}(["'`])(?:https?:\/\/[^/"'`]+)?(\/[^"'`\s]*)\2/gi;
const parts = (p) => p.replace(/[?#].*$/, '').split('/').filter(Boolean), open = (x) => /^[:<{]|^\$\{|[}>]$/.test(x);
/** Tests that reach a function by asking for its web address, as in mockMvc.perform(get("/owners")) or client.get("/owners"). */
export function webTests(ws, file, caller) {
  const m = /^an? (?:(\S.*?) )?request for (\/\S*) arrives$/.exec(caller?.when ?? ''); if (!m) return [];
  const verbs = m[1]?.toLowerCase().match(/[a-z]+/g)?.filter((v) => new RegExp(`^(${VERB})$`, 'i').test(v)) ?? [], want = parts(m[2]), own = ws.read(file), out = new Map();
  for (const f of ws.allFiles) {
    if (!isTestFile(f)) continue;
    let text; try { text = ws.read(f); } catch { continue; }
    for (const a of text.matchAll(ASKS)) {
      const have = parts(a[3]);
      if (have.length !== want.length || verbs.length && !verbs.includes(a[1].toLowerCase())) continue;
      if (!want.every((w, i) => w === have[i] || open(w))) continue;
      // /owners/new belongs to the function with exactly that address, not to the one for /owners/{id}.
      if (want.some((w, i) => open(w) && !open(have[i]) && new RegExp(`["'\`/]${literal(have.slice(i).join('/'))}["'\`]`).test(own))) continue;
      const line = text.slice(0, a.index).split('\n').length, t = (ws.files.get(f)?.symbols ?? []).filter((x) => x.kind !== 'class' && x.start <= line && x.end >= line).sort((x, y) => y.start - x.start)[0];
      const id = t?.id ?? `${f}:${line}`, input = `${a[1].toUpperCase()} ${a[3]}`, was = out.get(id);
      if (was) { if (!was.inputs.includes(input)) was.inputs.push(input); } else out.set(id, { name: t?.name ?? f.split('/').pop(), file: f, line: t?.start ?? line, inputs: [input], via: [] });
    }
  }
  return [...out.values()];
}
