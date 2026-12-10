(function () {

    angular
        .module('app')
        .controller('LanguageModelController', LanguageModelController);

    LanguageModelController.$inject = [
        'authService', 'projectsService', 'trainingService',
        'wikipediaService', 'weatherService',
        'languageModelService', 'remoteLanguageModelService', 'txtService', 'ngramsService',
        'utilService', 'loggerService',
        '$mdDialog', '$stateParams', '$scope', '$window', '$timeout', '$q'
    ];

    function LanguageModelController(authService, projectsService, trainingService,
                                     wikipediaService, weatherService,
                                     languageModelService, remoteLanguageModelService, txtService, ngramsService,
                                     utilService, loggerService,
                                     $mdDialog, $stateParams, $scope, $window, $timeout, $q) 
    {
        var vm = this;
        vm.authService = authService;

        $scope.projectId = $stateParams.projectId;
        $scope.userId = $stateParams.userId;



        // ===================================================================
        // DISPLAYING ERRORS
        // ===================================================================

        var alertId = 1;
        vm.errors = [];
        vm.warnings = [];
        vm.dismissAlert = function (type, errIdx) {
            vm[type].splice(errIdx, 1);
        };
        function displayAlert(type, status, errObj) {
            if (!errObj) {
                errObj = {};
            }
            else {
                // record the error
                loggerService.error(errObj);
                if (status === 500 && Sentry && Sentry.captureException) {
                    Sentry.captureException({ error : errObj, errortype : typeof (errObj) });
                }
            }

            $scope.$applyAsync(() => {
                vm[type].push({
                    alertid : alertId++,
                    message : errObj.message || errObj.error || 'Unknown error',
                    status : status
                });
                $window.scrollTo(0, 0);
            });
        }
        vm.displayAlert = displayAlert;

        // -------------------------------------------------------------------



        // ===================================================================
        // CURRENT PAGE STATE
        // ===================================================================

        $scope.PHASES = {
            INITIAL : 'initial',
            TOY : {
                CORPUS        : 'toy_corpus',
                CONTEXTWINDOW : 'toy_contextwindow',
                TOKENS        : 'toy_tokens',
                TEMPERATURE   : 'toy_temperature',
                READY         : 'toy_ready'
            },
            SMALL : {
                ARCHITECTURE  : 'small_architecture',
                CONTEXTWINDOW : 'small_contextwindow',
                TEMPERATURE   : 'small_temperature',
                RAGCONTEXT    : 'small_ragcontext',
                TOOLS         : 'small_tools',
                READY         : 'small_ready'
            },
            REMOTE : {
                MODEL       : 'remote_model',
                TEMPERATURE : 'remote_temperature',
                RAGCONTEXT  : 'remote_ragcontext',
                READY       : 'remote_ready'
            }
        };

        $scope.phase = $scope.PHASES.INITIAL;

        $scope.review = function (newphase) {
            $scope.phase = newphase;
        };

        // all model types
        $scope.loading = true;
        $scope.prompt = {
            message : ''
        };

        // small language models
        $scope.reconfiguring = false;
        $scope.generatedmessages = [];
        $scope.remoteModels = [];
        $scope.remoteContextWindow = undefined;
        $scope.remoteConnecting = false;
        let remoteModelsRequestId = 0;
        let remoteAbortController;

        // y-axis scale for the model architecture charts - expanded when
        //  a model too big for the normal scale is selected
        const SIZE_CHART_MAX = 1500;       // MB of storage
        const COMPLEXITY_CHART_MAX = 3.0;  // billions of parameters
        $scope.sizeChartMax = SIZE_CHART_MAX;
        $scope.complexityChartMax = COMPLEXITY_CHART_MAX;

        // tools that can be made available to small language models
        //  that support tool calling - each parameter is described
        //  as { name, type, description }, with the names of the
        //  parameters that are not optional listed in required
        $scope.slmTools = [
            {
                title : 'get_date_time',
                description : 'gets the current date and time',
                parameters : [],
                required : [],
                implementation : function () {
                    return new Date().toLocaleString(undefined, {
                        dateStyle : 'full',
                        timeStyle : 'medium'
                    });
                }
            },
            {
                title : 'multiply_two_numbers',
                description : 'multiplies two numbers together',
                parameters : [
                    { name : 'number1', type : 'Number', description : 'first number to multiply' },
                    { name : 'number2', type : 'Number', description : 'second number to multiply' }
                ],
                required : [ 'number1', 'number2' ],
                implementation : function (args) {
                    return String(args.number1 * args.number2);
                }
            },
            {
                title : 'get_weather',
                description : 'gets the current weather for a place - including temperature and wind speed',
                parameters : [
                    { name : 'latitude',  type: 'Number', description : 'how far north or south the place is, e.g. 51.5 for London UK' },
                    { name : 'longitude', type: 'Number', description : 'how far east or west the place is, e.g. -0.1 for London UK' }
                ],
                required : [ 'latitude', 'longitude' ],
                implementation : function (args) {
                    return weatherService.getCurrentWeather(args.latitude, args.longitude)
                        .then((weather) => {
                            return weather.description + ', ' +
                                   'temperature is ' + weather.temperature + '°C ' +
                                   'wind speed is ' + weather.windspeed + ' km/h';
                        });
                }
            }
        ];

        // toy language models
        $scope.corpus = [];
        $scope.generatedtokens = [];
        $scope.hovertoken = undefined;
        $scope.hoverexplain = undefined;
        $scope.testfeedbacknomatch = false;
        $scope.testfeedbackmoretokens = false;
        let tokenToRecompute;
        let analyzedCorpus;

        // small language models
        $scope.ageWarningDisplayed = false;

        // -------------------------------------------------------------------



        // ===================================================================
        // PAGE INITIALISATION
        // ===================================================================

        // check the user is logged in
        authService.getProfileDeferred()
            .then((profile) => {
                vm.profile = profile;

                // load saved project info
                loggerService.debug('[ml4klanguage] getting project info');
                return projectsService.getProject($scope.projectId, $scope.userId, profile.tenant);
            })
            .then((project) => {
                $scope.project = project;

                // retrieve saved model setup

                if ($scope.project.modeltype === 'small') {
                    return restoreSavedSmallLanguageModel();
                }
                else if ($scope.project.modeltype === 'toy') {
                    return restoreSavedToyLanguageModel();
                }
                else if ($scope.project.modeltype === 'remote') {
                    return restoreSavedRemoteLanguageModel();
                }
                else {
                    // incorrect project type - message will be shown
                }
            })
            .then(() => {
                $scope.loading = false;
                if ($scope.project.modeltype === 'remote' && $scope.project.remote.url && $scope.project.remote.model) {
                    // Refresh the selected model's reported context window when
                    // restoring a saved remote model, so the read-only display
                    // reflects the server's current settings.
                    $scope.findRemoteModels(true);
                }
            })
            .catch((err) => {
                loggerService.error('[ml4klanguage] init error', err);
                displayAlert('errors', err.status, err.data ? err.data : err);
            });

        function restoreSavedSmallLanguageModel() {
            return setupSlmSupport()
                .then(() => {
                    if ($scope.project.slm && $scope.project.slm.id) {
                        $scope.lookupSmallLanguageModelDetails();
                        $scope.project.slm.toolsenabled ??= false;
                        return $scope.downloadModel()
                            .then((succeeded) => {
                                if (succeeded) {
                                    $scope.project.slm.ready = true;
                                    $scope.phase = $scope.PHASES.SMALL.READY;
                                }
                            });
                    }
                    else {
                        $scope.project.slm = {
                            temperature : 1.0,
                            topp : 1.0,
                            toolsenabled : null
                        };
                        $scope.phase = $scope.PHASES.SMALL.ARCHITECTURE;
                    }
                });
        }
        function restoreSavedToyLanguageModel() {
            loggerService.debug('[ml4klanguage] restoreSavedToyLanguageModel');
            return trainingService.getTraining(
                    $scope.projectId,
                    $scope.userId,
                    $scope.project.classid
                )
                .then((docs) => {
                    $scope.$applyAsync(() => {
                        for (const doc of docs) {
                            $scope.corpus.push({
                                id : doc.id,
                                title : doc.title,
                                type : doc.type
                            });
                        }
                    });

                    loggerService.debug('[ml4klanguage] restored corpus', docs.length);

                    if (!$scope.project.toy) {
                        loggerService.debug('[ml4klanguage] no model config stored - initialising');
                        $scope.project.toy = {
                            ngrams : 0,
                            temperature : 1.0,
                            topp : 1.0
                        };
                    }
                    else {
                        loggerService.debug('[ml4klanguage] restored model config', $scope.project.toy);
                    }

                    $scope.phase = $scope.PHASES.TOY.CORPUS;
                    if (docs.length > 0 && $scope.project.toy.ngrams) {
                        loggerService.debug('[ml4klanguage] restoring corpus tokens');
                        try {
                            const model = ngramsService.createModel(docs.map((doc) => doc.contents));
                            if (!model.isEmpty()) {
                                analyzedCorpus = model;
                                $scope.project.toy.tokens = analyzedCorpus.summary($scope.project.toy.ngrams + 1);
                                selectFirstToken();
                                $scope.recomputeProbabilities();
                                $scope.phase = $scope.PHASES.TOY.READY;
                                $scope.project.toy.ready = true;
                            }
                        }
                        catch (err) {
                            loggerService.error('[ml4klanguage] error restoring corpus tokens', err);
                            analyzedCorpus = undefined;
                            displayAlert('errors', 500, err);
                        }
                    }
                });
        }

        function restoreSavedRemoteLanguageModel() {
            $scope.project.remote = angular.extend({
                url : '',
                model : '',
                temperature : 1.0,
                topp : 1.0,
                initialcontext : { state : 'none' }
            }, $scope.project.remote || {});

            $scope.phase = $scope.project.remote.url && $scope.project.remote.model ?
                $scope.PHASES.REMOTE.READY : $scope.PHASES.REMOTE.MODEL;
        }

        // -------------------------------------------------------------------



        // ===================================================================
        // CHOOSE MODEL TYPE FOR THE FIRST TIME
        //   starting phase:     INITIAL
        //   finishing phase:    TOY.CORPUS
        //                       SMALL.ARCHITECTURE
        // ===================================================================
        $scope.modelTypeSwitch = function (type) {
            $scope.modeltype = type;
        };
        // invoked when the user clicks Next after choosing project type
        $scope.chooseModelType = function (type) {
            loggerService.debug('[ml4klanguage] chooseModelType', type);

            // ignore clicks while page is updating
            if ($scope.loading) {
                return;
            }

            // ignore clicks if we already have a model type
            if ($scope.project.modeltype) {
                return;
            }

            $scope.loading = true;
            projectsService.setLanguageModelType($scope.project, type)
                .then(() => {
                    if (type === 'toy') {
                        return $q.resolve();
                    }
                    else if (type === 'small') {
                        return setupSlmSupport();
                    }
                    else if (type === 'remote') {
                        return $q.resolve();
                    }
                    else {
                        loggerService.error('[ml4klanguage] unexpected model type', type);
                        throw new Error('Unexpected model type');
                    }
                })
                .then(() => {
                    if (type === 'toy') {
                        $scope.project.toy = {
                            ngrams : 0,
                            temperature : 1.0,
                            topp : 1.0
                        };
                        $scope.phase = $scope.PHASES.TOY.CORPUS;
                    }
                    else if (type === 'small') {
                        $scope.project.slm = {
                            temperature : 1.0,
                            topp : 1.0,
                            toolsenabled : null
                        };
                        $scope.phase = $scope.PHASES.SMALL.ARCHITECTURE;
                    }
                    else if (type === 'remote') {
                        $scope.project.remote = {
                            url : '',
                            model : '',
                            temperature : 1.0,
                            topp : 1.0,
                            initialcontext : { state : 'none' }
                        };
                        $scope.remoteModels = [];
                        $scope.phase = $scope.PHASES.REMOTE.MODEL;
                    }

                    $scope.project.modeltype = type;

                    $scope.$applyAsync(() => {
                        $scope.loading = false;
                    });
                })
                .catch((err) => {
                    loggerService.error('[ml4klanguage] Failed to choose model type', err);
                    $scope.loading = false;
                    displayAlert('errors', 500, err);
                });
        };

        $scope.remoteServerUrlChanged = function () {
            remoteModelsRequestId++;
            $scope.remoteConnecting = false;
            $scope.remoteModels = [];
            $scope.remoteContextWindow = undefined;
            $scope.project.remote.model = '';
            $scope.resetContextWindow();
            $scope.phase = $scope.PHASES.REMOTE.MODEL;
        };

        $scope.remoteModelChanged = function () {
            updateRemoteContextWindow();
            $scope.resetContextWindow();
            $scope.phase = $scope.PHASES.REMOTE.MODEL;
        };

        function updateRemoteContextWindow() {
            const selectedModel = $scope.remoteModels.find((model) => model.id === $scope.project.remote.model);
            $scope.remoteContextWindow = selectedModel ? selectedModel.contextWindow : undefined;
        }

        $scope.initRemoteModelTemperature = function () {
            $scope.phase = $scope.PHASES.REMOTE.TEMPERATURE;
        };

        $scope.initRemoteModelContext = function () {
            $scope.phase = $scope.PHASES.REMOTE.RAGCONTEXT;
        };

        $scope.findRemoteModels = function (suppressErrors) {
            if ($scope.remoteConnecting || $scope.loading || !$scope.project.remote.url) {
                return;
            }

            $scope.remoteConnecting = true;
            $scope.remoteModels = [];
            $scope.remoteContextWindow = undefined;
            const requestId = ++remoteModelsRequestId;
            const serverUrl = $scope.project.remote.url;
            const previouslySelectedModel = $scope.project.remote.model;

            return $q.when()
                .then(() => remoteLanguageModelService.getModels(serverUrl))
                .then((result) => {
                    if (requestId !== remoteModelsRequestId) {
                        return;
                    }
                    $scope.project.remote.url = result.apiBaseUrl;
                    $scope.remoteModels = result.models;

                    const selectedModel = result.models.find((model) => model.id === previouslySelectedModel);
                    if (selectedModel) {
                        $scope.project.remote.model = selectedModel.id;
                    }
                    else if (result.models.length === 1) {
                        $scope.project.remote.model = result.models[0].id;
                    }
                    else {
                        $scope.project.remote.model = '';
                    }
                    updateRemoteContextWindow();
                })
                .catch((err) => {
                    if (requestId !== remoteModelsRequestId) {
                        return;
                    }
                    loggerService.error('[ml4klanguage] Failed to connect to remote model server', err);
                    if (!suppressErrors) {
                        displayAlert('errors', 400, err);
                    }
                })
                .finally(() => {
                    if (requestId === remoteModelsRequestId) {
                        $scope.remoteConnecting = false;
                    }
                });
        };


        // ===================================================================
        // TOY LANGUAGE MODEL - CORPUS MANAGEMENT
        // ===================================================================

        // called on any corpus changes - recomputes the tokens using the updated corpus
        function modifyCorpus() {
            loggerService.debug('[ml4klanguage] modifyCorpus');
            if ($scope.project.toy && analyzedCorpus) {
                $scope.loading = true;
                return parseCorpus()
                    .then(() => {
                        $scope.$applyAsync(() => { $scope.loading = false; });
                    })
                    .catch((err) => {
                        loggerService.error('[ml4klanguage] error parsing corpus', err);
                        $scope.loading = false;
                        displayAlert('errors', 500, err);
                    });
            }
        }

        // -------------------------------------------------------------------

        // makes changes to the corpus stored in browser storage

        function addToyCorpusItem (type, title, contents) {
            return trainingService.newTrainingData(
                    $scope.projectId,
                    $scope.userId,
                    $scope.project.classid,
                    $scope.project.type,
                    'local',
                    { type, title, contents }
                )
                .then((added) => {
                    $scope.$applyAsync(() => {
                        $scope.corpus.push({
                            id : added.id,
                            title : added.title,
                            type : added.type
                        });
                    });

                    modifyCorpus();
                })
                .catch((err) => {
                    loggerService.error('[ml4klanguage] Failed to store corpus');
                    displayAlert('errors', 500, err);
                });
        }
        function addToyCorpusItems (items) {
            return trainingService.bulkAddTrainingData(
                    $scope.project,
                    items,
                    $scope.userId,
                    $scope.project.classid
                )
                .then((allAdded) => {
                    $scope.$applyAsync(() => {
                        for (const added of allAdded) {
                            $scope.corpus.push({
                                id : added.id,
                                title : added.title,
                                type : added.type
                            });
                        }
                    });

                    modifyCorpus();
                })
                .catch((err) => {
                    loggerService.error('[ml4klanguage] Failed to store corpus');
                    displayAlert('errors', 500, err);
                });
        }

        // called on clicking the delete button - no dialog/confirmation needed
        $scope.removeCorpusDoc = function (id) {
            return trainingService.deleteTrainingData(
                    $scope.projectId,
                    $scope.userId,
                    $scope.project.classid,
                    id
                )
                .then(() => {
                    $scope.$applyAsync(() => {
                        $scope.corpus = $scope.corpus.filter((doc) => doc.id !== id);
                    });

                    modifyCorpus();
                });
        };


        // UI functions - displays dialogs for adding content to the corpus

        // add free text - invoked on clicking "Add text" button
        $scope.addCorpusText = function (ev) {
            $mdDialog.show({
                locals : {
                    dlgtitle : 'LANGUAGEMODEL.CORPUS.ADDTEXT',
                    placeholder : 'Corpus text'
                },
                controller : function ($scope, locals) {
                    $scope.dlgtitle = locals.dlgtitle;
                    $scope.placeholder = locals.placeholder;

                    $scope.hide = function() {
                        $mdDialog.hide();
                    };
                    $scope.cancel = function() {
                        $mdDialog.cancel();
                    };
                    $scope.confirm = function(resp) {
                        $mdDialog.hide(resp);
                    };
                },
                templateUrl : 'static/components/languagemodel/corpustext.tmpl.html',
                targetEvent : ev,
                clickOutsideToClose : true
            })
            .then(
                function (resp) {
                    addToyCorpusItem('text', resp.title, resp.contents);
                },
                function() {
                    // cancelled. do nothing
                }
            );
        };

        // add contents of Wikipedia page - invoked on clicking "Wikipedia" button
        $scope.addWikipediaPage = function (ev) {
            $mdDialog.show({
                locals : {
                    dlgtitle : 'LANGUAGEMODEL.CORPUS.ADDWIKIPEDIA'
                },
                controller : function ($scope, locals) {
                    $scope.dlgtitle = locals.dlgtitle;
                    $scope.title = '';
                    $scope.contents = '';

                    $scope.hide = function() {
                        $mdDialog.hide();
                    };
                    $scope.cancel = function() {
                        $mdDialog.cancel();
                    };
                    $scope.confirm = function(resp) {
                        $mdDialog.hide(resp);
                    };

                    $scope.search = function (title) {
                        if (title) {
                            wikipediaService.searchByTitle(title)
                                .then((contents) => { $scope.contents = contents });
                        }
                    };
                },
                templateUrl : 'static/components/languagemodel/wikipedia.tmpl.html',
                targetEvent : ev,
                clickOutsideToClose : true
            })
            .then(
                function (resp) {
                    addToyCorpusItem('wikipedia', resp.title, resp.contents);
                },
                function() {
                    // cancelled. do nothing
                }
            );
        };

        // add contents of a text file - invoked after choosing files from file picker
        $scope.addCorpusFile = function (ev) {
            if (ev.currentTarget && ev.currentTarget.files) {
                return txtService.getContents(ev.currentTarget.files)
                    .then((allFiles) => {
                        addToyCorpusItems(allFiles);
                    })
                    .catch((err) => {
                        if (err && err.message === txtService.NOT_TEXT_FILE) {
                            displayAlert('errors', 400, err);
                        }
                        else {
                            displayAlert('errors', 500, { message : 'There was a problem reading one of your files' });
                        }
                    });
            }
        };

        // -------------------------------------------------------------------



        // ===================================================================
        // TOY LANGUAGE MODEL - CORPUS PROCESSING - turning into n-grams
        // ===================================================================

        function parseCorpus() {
            loggerService.debug('[ml4klanguage] parseCorpus');
            return trainingService.getTraining($scope.projectId, $scope.userId, $scope.project.classid)
                .then((corpus) => {
                    const model = ngramsService.createModel(corpus.map((doc) => doc.contents));
                    if (model.isEmpty()) {
                        displayAlert('warnings', 400, { message : 'Please add more text to your corpus' });
                        $scope.phase = $scope.PHASES.TOY.CORPUS;

                        // discard any previous analysis 
                        analyzedCorpus = undefined;
                        delete $scope.project.toy.tokens;
                        $scope.project.toy.ready = false;

                        return;
                    }

                    analyzedCorpus = model;
                });
        }

        // -------------------------------------------------------------------



        // ===================================================================
        // TOY LANGUAGE MODEL - DISPLAYING TOKENS
        //   starting phase:     TOY.CORPUS
        //   finishing phase:    TOY.CONTEXTWINDOW
        // ===================================================================
        // invoked when the user clicks Next after preparing their corpus for the first time
        $scope.confirmCorpus = function () {
            $scope.phase = $scope.PHASES.TOY.CONTEXTWINDOW;
        };





        // ===================================================================
        // TOY LANGUAGE MODEL - GENERATING TOKENS
        // ===================================================================

        // invoked on clicking the 'Change' button
        $scope.changeNgramSize = function () {
            loggerService.debug('[ml4klanguage] changeNgramSize');

            // clicking the button adds 1 to n-grams - until we reach 3 - then we go round back to 1
            const previousNgrams = $scope.project.toy.ngrams;
            $scope.project.toy.ngrams = ($scope.project.toy.ngrams === 3 ? 1 : $scope.project.toy.ngrams + 1);

            // if we have tokens, switch to the one based on the new ngrams choice
            //  - clearing any current selection
            if ($scope.project.toy.tokens) {
                let tokens;
                try {
                    tokens = analyzedCorpus.summary($scope.project.toy.ngrams + 1);
                }
                catch (err) {
                    // stay on the previous ngrams choice, which still matches
                    //  the tokens being displayed
                    loggerService.error('[ml4klanguage] error changing ngram size', err);
                    $scope.project.toy.ngrams = previousNgrams;
                    displayAlert('errors', 500, err);
                    return;
                }
                $scope.project.toy.tokens = tokens;
                $scope.project.toy.tokens.forEach(deselect);
                tokenToRecompute = undefined;
                delete $scope.confirmTokens;
            }

            // if the user is viewing the tokens, highlight the most common token
            // if the user is viewing probability scores, recompute with the new ngram size
            selectFirstToken();
            $scope.recomputeProbabilities();
        };
        // -------------------------------------------------------------------



        // ===================================================================
        // TOY LANGUAGE MODEL - DISPLAYING TOKENS
        //   starting phase:     TOY.CONTEXTWINDOW
        //   finishing phase:    TOY.TOKENS
        // ===================================================================
        // invoked when the user clicks Next after choosing number of ngrams for the first time
        $scope.initTokens = function () {
            loggerService.debug('[ml4klanguage] initTokens');

            let corpusFn;
            if (analyzedCorpus) {
                // we already have a corpus - no need to parse the corpus again
                corpusFn = $q.resolve();
            }
            else {
                corpusFn = parseCorpus();
            }

            $scope.loading = true;
            corpusFn
                .then(() => {
                    if (analyzedCorpus) {
                        $scope.project.toy.tokens = analyzedCorpus.summary($scope.project.toy.ngrams + 1);
                        $scope.phase = $scope.PHASES.TOY.TOKENS;
                        selectFirstToken();
                    }
                    $scope.$applyAsync(() => {
                        $scope.loading = false;
                    });
                })
                .catch((err) => {
                    loggerService.error('[ml4klanguage] error parsing corpus', err);
                    $scope.loading = false;
                    displayAlert('errors', 500, err);
                });
        };

        // handle clicks on tokens in the sample tokens view
        $scope.toggleToken = function (token, others, parents) {
            delete $scope.confirmTokens;

            token.selected = !token.selected;
            if (token.selected) {
                others
                    .filter((t) => t.token !== token.token)
                    .forEach(deselect);

                if (parents.length === ($scope.project.toy.ngrams + 1)) {
                    $scope.confirmTokens = {
                        text :combineTokens(parents),
                        count : token.count
                    };
                }
            }
            else {
                deselect(token);
            }
        };

        // handle clicks on tokens in the probability tokens view
        $scope.highlightToken = function (selected, depth, token, others, parents) {
            if (selected) { return; }

            if (depth === $scope.project.toy.ngrams) {
                return;
            }

            $scope.toggleToken(token, others, parents);

            if (depth === ($scope.project.toy.ngrams - 1)) {
                tokenToRecompute = token;
                $scope.recomputeProbabilities();
            }
        };

        // -------------------------------------------------------------------



        // ===================================================================
        // TOY LANGUAGE MODEL - SELECTING TEMPERATURE / TOP-P
        //   starting phase:     TOY.TOKENS
        //   finishing phase:    TOY.TEMPERATURE
        // ===================================================================
        // invoked when the user clicks Next after viewing the sample tokens
        $scope.initToyModelTemperature = function () {
            loggerService.debug('[ml4klanguage] initToyModelTemperature');

            $scope.loading = true;
            $scope.phase = $scope.PHASES.TOY.TEMPERATURE;

            selectFirstToken();
            $scope.recomputeProbabilities();

            $scope.loading = false;
        };

        // when changing the tokens, any existing selection may become invalid
        //  this function deselects any current selection, and selects the
        //  first token instead
        function selectFirstToken () {
            // nothing to do if there aren't any tokens yet
            if (!$scope.project.toy.tokens) {
                return;
            }

            // clear current selection
            $scope.project.toy.tokens.forEach(deselect);

            if ($scope.project.toy.tokens.length === 0) {
                displayAlert('warnings', 400, { message : 'Please add more text to your corpus' });
            }
            else {
                // walk the ngrams tree, building up the joined up text to display
                //  in the "confirmTokens" box
                let nextToken = $scope.project.toy.tokens[0];
                $scope.confirmTokens = { text : '' };
                const selectionLength = ($scope.phase === $scope.PHASES.TOY.TOKENS) ? $scope.project.toy.ngrams + 1 : $scope.project.toy.ngrams;
                let parent;
                for (let i = 0; i < selectionLength; i++) {
                    $scope.confirmTokens = {
                        text : combineTokens([ $scope.confirmTokens.text, nextToken.token ]),
                        count : nextToken.count
                    };

                    nextToken.selected = true;

                    parent = nextToken;
                    nextToken = nextToken.next[0];
                }

                // token to display probability scores for is the parent of the
                //  selected word
                tokenToRecompute = parent;
            }
        }

        // recursively deselect all tokens
        function deselect(token) {
            token.selected = false;
            token.next.forEach(deselect);
        }

        // called when selecting a token, or modifying the temperature/topp score
        //  which impacts an already-selected token
        $scope.recomputeProbabilities = function () {
            $scope.generatedtokens = [];
            $scope.hovertoken = undefined;
            $scope.hoverexplain = undefined;

            if (tokenToRecompute) {
                let totalScaled = 0;
                for (const t of tokenToRecompute.next) {
                    if (t.cumprob > $scope.project.toy.topp) {
                        t.viz = 0;
                    }
                    else {
                        t._temp = Math.pow(t.count, 1 / $scope.project.toy.temperature);
                        totalScaled += t._temp;
                    }
                }
                for (const t of tokenToRecompute.next) {
                    if (t.cumprob <= $scope.project.toy.topp) {
                        t.viz = t._temp / totalScaled * 100;
                        if (t.viz < 1) {
                            t.viz = 0;
                        }
                        delete t._temp;
                    }
                }
            }
        }

        // -------------------------------------------------------------------




        // ===================================================================
        // SMALL LANGUAGE MODEL - SETUP
        // ===================================================================

        // Invoked when creating a new small language model project, or restoring a saved one
        //   Loads the web-llm library used to operate language models
        function setupSlmSupport () {
            return languageModelService.getSupportedModels()
                .then((supportedModels) => {
                    loggerService.debug('[ml4klanguage] supported models', supportedModels);
                    $scope.slmModels = supportedModels;
                    $scope.sizeChartData = $scope.slmModels.map((m) => {
                        return { id : m.id, label : m.label, value : m.storagemb };
                    });
                    $scope.complexityChartData = $scope.slmModels.map((m) => {
                        return { id : m.id, label : m.label, value : m.billionparameters };
                    });

                    return utilService.loadWebLlmProjectSupport();
                })
                .then((webllm) => {
                    $scope.webllmEngine = new webllm.MLCEngine({
                        // display download progress
                        initProgressCallback : (report) => {
                            if (!$scope.reconfiguring ||
                                ($scope.reconfiguring && report.progress === 1))
                            {
                                $scope.$applyAsync(() => {
                                    $scope.project.slm.download = report.progress * 100;
                                });
                            }
                            // log download progress
                            loggerService.debug('[ml4klanguage] Initialising model', report.text);
                        }
                    });
                });
        }

        $scope.dismissAgeWarning = function () {
            $scope.ageWarningDisplayed = true;
        }

        // -------------------------------------------------------------------



        // ===================================================================
        // SMALL LANGUAGE MODEL - DOWNLOAD MODEL
        // ===================================================================

        // this can be called if the user clicks the Download button, or if they
        //  change the size of the context window for a previously downloaded model
        $scope.downloadModel = function () {
            loggerService.debug('[ml4klanguage] downloadModel', $scope.project.slm.id);

            if ($scope.reconfiguring) {
                // download progress isn't displayed if we're doing this
                //  because of a change to the context window size (as we
                //  assume it should be quick)
            }
            else {
                // placeholder animation to get started until the first
                //  progress report is received
                $scope.project.slm.download = 101;
            }

            $scope.generating = false;
            $scope.resetContextWindow();

            const modelCfg = {};
            if ($scope.project.slm.contextwindow) {
                modelCfg.context_window_size = parseInt($scope.project.slm.contextwindow, 10);
            }

            loggerService.debug('[ml4klanguage] Using model config', modelCfg);

            return $scope.webllmEngine.reload($scope.project.slm.id, modelCfg)
                .then(() => {
                    loggerService.debug('[ml4klanguage] Downloaded model');

                    if (!$scope.reconfiguring) {
                        $scope.phase = $scope.PHASES.SMALL.CONTEXTWINDOW;
                    }
                    return true;
                })
                .catch((err) => {
                    loggerService.error('[ml4klanguage] Failed to download model', err);
                    if (err.message && err.message.startsWith('WebGPU is not supported')) {
                        displayAlert('errors', 400,
                            { message : 'Running small language models in Machine Learning for Kids uses ' +
                                        'a web browser feature called "WebGPU". WebGPU is not enabled in your ' +
                                        'browser. '});
                    }
                    else if (err.message && err.message.includes('insufficient memory or other GPU constraints')) {
                        if ($scope.project.slm.id === 'SmolLM2-135M-Instruct-q0f16-MLC') {
                            displayAlert('errors', 500,
                                { message : 'Sorry! Model could not be loaded - this could be because your computer ' +
                                            'does not have enough memory to run a small language model.'});
                        }
                        else {
                            displayAlert('errors', 400,
                                { message : 'Model could not be loaded - this could be because your computer ' +
                                            'does not have enough memory to run the model you have chosen. ' +
                                            'Try choosing a smaller model.'});
                        }
                    }
                    else if (err.message && err.message.startsWith('Cannot initialize runtime because of requested')) {
                        displayAlert('errors', 400,
                            { message : 'Running small language models in Machine Learning for Kids needs ' +
                                        'powerful computer hardware. Sorry, your computer does not meet the WebGPU ' +
                                        'requirements. '});
                    }
                    else {
                        displayAlert('errors', 500,
                            { message : (err.message || 'Something went wrong.') +
                                        ' It might help to refresh the page.'});
                    }
                    return false;
                });
        };

        // invoked when the user picks a different model from the list
        //  (not used when restoring a saved project, so that the saved
        //   tools choice is kept)
        $scope.changeSmallLanguageModel = function () {
            loggerService.debug('[ml4klanguage] changeSmallLanguageModel');

            $scope.lookupSmallLanguageModelDetails();

            // the tools choice needs to be made again for the new model
            //  (models without tool support have tools disabled)
            $scope.project.slm.toolsenabled = $scope.project.slm.toolsupport ? null : false;
        };

        // the selected model has changed - update the UI with info about the new model
        $scope.lookupSmallLanguageModelDetails = function () {
            loggerService.debug('[ml4klanguage] lookupSmallLanguageModelDetails');

            if ($scope.project.slm.id) {
                const identifiedModel = $scope.slmModels.find((m) => m.id === $scope.project.slm.id) ||
                                        languageModelService.getAllModels().find((m) => m.id === $scope.project.slm.id);

                if (!identifiedModel) {
                    return;
                }

                $scope.project.slm.version = identifiedModel.version;
                $scope.project.slm.size = identifiedModel.size;
                $scope.project.slm.label = identifiedModel.label;
                $scope.project.slm.developer = identifiedModel.developer;
                $scope.project.slm.storage = identifiedModel.storage;
                $scope.project.slm.toolsupport = identifiedModel.toolsupport;

                // outlier models don't fit the normal chart scale, so the
                //  y-axis is expanded they are selected (bars taller
                //  than the scale allows are cropped by the chart)
                $scope.sizeChartMax = Math.max(SIZE_CHART_MAX, identifiedModel.storagemb);
                $scope.complexityChartMax = Math.max(COMPLEXITY_CHART_MAX, identifiedModel.billionparameters);

                // reset current download status
                $scope.project.slm.ready = false;
                delete $scope.project.slm.download;
                $scope.phase = $scope.PHASES.SMALL.ARCHITECTURE;
            }
        };

        // size of context window has been modified
        $scope.modifySmallModelContextWindow = function () {
            loggerService.debug('[ml4klanguage] modifySmallModelContextWindow');

            // guard against overlapping calls to webllmEngine.reload() -
            //  the underlying WebGPU device cannot tolerate two reloads
            //  running concurrently, and can be left in an unrecoverable
            //  state (surfaced as an unhandled "OperationError: A valid
            //  external Instance reference no longer exists" rejection
            //  from deep inside the webllm library - MACHINELEARNINGFORKIDS-6ZG)
            if ($scope.reconfiguring) {
                return;
            }

            $scope.reconfiguring = true;
            $scope.downloadModel()
                .then(() => {
                    $scope.$applyAsync(() => {
                        $scope.reconfiguring = false;
                    });
                });
        };


        // -------------------------------------------------------------------



        // ===================================================================
        // SMALL LANGUAGE MODEL - SELECTING TEMPERATURE / TOP-P
        //   starting phase:     SMALL.CONTEXTWINDOW
        //   finishing phase:    SMALL.TEMPERATURE
        // ===================================================================
        // invoked when the user clicks Next after viewing the sample tokens
        $scope.initSmallModelTemperature = function () {
            loggerService.debug('[ml4klanguage] initSmallModelTemperature');
            $scope.phase = $scope.PHASES.SMALL.TEMPERATURE;
        };

        // -------------------------------------------------------------------


        // ===================================================================
        // SMALL LANGUAGE MODEL - PROVIDING RAG CONTEXT DOCUMENT
        //   starting phase:     SMALL.TEMPERATURE
        //   finishing phase:    SMALL.RAGCONTEXT
        // ===================================================================
        // invoked when the user clicks Next after specifying temp / top-p
        $scope.initSmallModelContext = function () {
            loggerService.debug('[ml4klanguage] initSmallModelContext');
            $scope.phase = $scope.PHASES.SMALL.RAGCONTEXT;
        };
        function getModelConfigForContext(modelType) {
            return modelType === 'remote' ? $scope.project.remote : $scope.project.slm;
        }
        function saveModelConfigForContext(modelType) {
            return modelType === 'remote' ? saveRemoteLanguageModel() : saveSmallLanguageModel();
        }
        function saveContextConfigIfReady(modelType) {
            if ((modelType === 'remote' && $scope.phase === $scope.PHASES.REMOTE.READY) ||
                (modelType === 'small' && $scope.phase === $scope.PHASES.SMALL.READY))
            {
                return saveModelConfigForContext(modelType);
            }
        }
        function getInitialContextFor(modelType) {
            const modelConfig = getModelConfigForContext(modelType);
            return modelConfig && modelConfig.initialcontext;
        }
        function setInitialContextState(modelType, state) {
            $scope.resetContextWindow();
            const modelConfig = getModelConfigForContext(modelType);
            if (!modelConfig.initialcontext) {
                modelConfig.initialcontext = {};
            }
            modelConfig.initialcontext.state = state;
            return saveContextConfigIfReady(modelType);
        }

        $scope.smallModelInitialContextClear = function (modelType) {
            return setInitialContextState(modelType === 'remote' ? 'remote' : 'small', 'none');
        };
        $scope.smallModelInitialContextSet = function (modelType) {
            return setInitialContextState(modelType === 'remote' ? 'remote' : 'small', 'provide');
        };
        $scope.removeContextDoc = function (modelType) {
            modelType = modelType === 'remote' ? 'remote' : 'small';
            $scope.resetContextWindow();

            const initialcontext = getInitialContextFor(modelType);
            if (initialcontext) {
                delete initialcontext.doc;
            }

            return saveContextConfigIfReady(modelType);
        };
        $scope.addContextText = function (ev, modelType) {
            modelType = modelType === 'remote' ? 'remote' : 'small';
            const initialcontext = getInitialContextFor(modelType);
            $mdDialog.show({
                locals : {
                    dlgtitle : 'LANGUAGEMODEL.INITIALCONTEXT.ADDTEXT',
                    placeholder : 'Initial context text',
                    contents : initialcontext && initialcontext.doc && initialcontext.doc.contents ? initialcontext.doc.contents : '',
                },
                controller : function ($scope, locals) {
                    $scope.dlgtitle = locals.dlgtitle;
                    $scope.placeholder = locals.placeholder;
                    $scope.contents = locals.contents;
                    $scope.initialcontext = true;

                    $scope.hide = function() {
                        $mdDialog.hide();
                    };
                    $scope.cancel = function() {
                        $mdDialog.cancel();
                    };
                    $scope.confirm = function(resp) {
                        $mdDialog.hide(resp);
                    };
                },
                templateUrl : 'static/components/languagemodel/corpustext.tmpl.html',
                targetEvent : ev,
                clickOutsideToClose : true
            })
            .then(
                function (resp) {
                    getModelConfigForContext(modelType).initialcontext = {
                        state : 'provide',
                        doc : {
                            type : 'text',
                            title : 'text',
                            contents : resp.contents
                        }
                    };
                    $scope.resetContextWindow();
                    saveModelConfigForContext(modelType);
                },
                function() {
                    // cancelled. do nothing
                }
            );
        };
        $scope.addContextFile = function (ev, input, modelType) {
            modelType = modelType === 'remote' ? 'remote' : 'small';
            const files = input && input.files ? input.files : ev.currentTarget && ev.currentTarget.files;
            if (files) {
                return txtService.getContents(files)
                    .then((allFiles) => {
                        getModelConfigForContext(modelType).initialcontext = {
                            state : 'provide',
                            doc : allFiles[0]
                        };

                        saveModelConfigForContext(modelType);
                        $scope.resetContextWindow();
                    })
                    .catch((err) => {
                        if (err && err.message === txtService.NOT_TEXT_FILE) {
                            displayAlert('errors', 400, err);
                        }
                        else {
                            displayAlert('errors', 500, { message : 'There was a problem reading your file' });
                        }
                    });
            }
        };
        $scope.addContextWikipediaPage = function (ev, modelType) {
            modelType = modelType === 'remote' ? 'remote' : 'small';
            const initialcontext = getInitialContextFor(modelType);
            $mdDialog.show({
                locals : {
                    dlgtitle : 'LANGUAGEMODEL.INITIALCONTEXT.ADDWIKIPEDIA',
                    title : initialcontext &&
                                initialcontext.doc &&
                                initialcontext.doc.contents &&
                                initialcontext.doc.type === 'wikipedia' ? initialcontext.doc.title : '',
                    contents : initialcontext &&
                                initialcontext.doc &&
                                initialcontext.doc.contents &&
                                initialcontext.doc.type === 'wikipedia' ? initialcontext.doc.contents : '',
                },
                controller : function ($scope, locals) {
                    $scope.dlgtitle = locals.dlgtitle;
                    $scope.title = locals.title;
                    $scope.contents = locals.contents;

                    $scope.hide = function() {
                        $mdDialog.hide();
                    };
                    $scope.cancel = function() {
                        $mdDialog.cancel();
                    };
                    $scope.confirm = function(resp) {
                        $mdDialog.hide(resp);
                    };

                    $scope.search = function (title) {
                        if (title) {
                            wikipediaService.searchByTitle(title)
                                .then((contents) => { $scope.contents = contents });
                        }
                    };
                },
                templateUrl : 'static/components/languagemodel/wikipedia.tmpl.html',
                targetEvent : ev,
                clickOutsideToClose : true
            })
            .then(
                function (resp) {
                    getModelConfigForContext(modelType).initialcontext = {
                        state : 'provide',
                        doc : {
                            type : 'wikipedia',
                            title : resp.title,
                            contents : resp.contents
                        }
                    };

                    saveModelConfigForContext(modelType);
                    $scope.resetContextWindow();
                },
                function() {
                    // cancelled. do nothing
                }
            );
        };

        // -------------------------------------------------------------------



        // ===================================================================
        // SMALL LANGUAGE MODEL - TOOLS
        //   starting phase:     SMALL.RAGCONTEXT
        //   finishing phase:    SMALL.TOOLS
        // ===================================================================
        // invoked when the user clicks Next after providing initial context
        $scope.initSmallModelTools = function () {
            loggerService.debug('[ml4klanguage] initSmallModelTools');
            if ($scope.project.slm.toolsupport) {
                $scope.phase = $scope.PHASES.SMALL.TOOLS;
            }
            else {
                $scope.setProjectReady();
            }
        };
        $scope.setSmallModelToolsEnabled = function (enabled) {
            $scope.project.slm.toolsenabled = enabled;

            if ($scope.phase === $scope.PHASES.SMALL.READY) {
                saveSmallLanguageModel();
            }
        };
        $scope.canRunTool = function (tool) {
            return tool.parameters.every((param) => {
                if (tool.required.indexOf(param.name) === -1) {
                    return true;
                }
                return param.testvalue !== undefined &&
                       param.testvalue !== null &&
                       param.testvalue !== '';
            });
        };
        $scope.tryTool = function (tool) {
            loggerService.debug('[ml4klanguage] tryTool', tool.title);

            const args = {};
            for (const param of tool.parameters) {
                if (param.testvalue !== undefined &&
                    param.testvalue !== null &&
                    param.testvalue !== '')
                {
                    args[param.name] = param.testvalue;
                }
            }

            tool.testoutput = '...';
            $q.when()
                .then(() => {
                    return tool.implementation(args);
                })
                .then((output) => {
                    tool.testoutput = String(output);
                })
                .catch((err) => {
                    loggerService.error('[ml4klanguage] tool error', err);
                    tool.testoutput = 'Error: ' + (err && err.message ? err.message : 'unable to run tool');
                });
        };

        // -------------------------------------------------------------------




        // ===================================================================
        // SAVE MODEL
        // ===================================================================
        // save the configuration for the current project
        function saveSmallLanguageModel() {
            return projectsService.storeSmallLanguageModelConfig($scope.project, {
                    id : $scope.project.slm.id,
                    contextwindow : $scope.project.slm.contextwindow,
                    temperature : $scope.project.slm.temperature,
                    topp : $scope.project.slm.topp,
                    initialcontext : $scope.project.slm.initialcontext,
                    toolsenabled : $scope.project.slm.toolsenabled
                })
                .then((updated) => {
                    updated.slm.download = $scope.project.slm.download;
                    updated.slm.ready = true;
                    updated.slm.toolsupport = $scope.project.slm.toolsupport;
                    return updated;
                });
        }
        function saveToyLanguageModel() {
            return projectsService.storeToyLanguageModelConfig($scope.project, {
                    ngrams : $scope.project.toy.ngrams,
                    temperature : $scope.project.toy.temperature,
                    topp : $scope.project.toy.topp
                })
                .then((updated) => {
                    updated.toy.ready = true;
                    updated.toy.tokens = $scope.project.toy.tokens;
                    return updated;
                });
        }
        function saveRemoteLanguageModel() {
            return projectsService.storeRemoteLanguageModelConfig($scope.project, {
                    url : $scope.project.remote.url,
                    model : $scope.project.remote.model,
                    temperature : $scope.project.remote.temperature,
                    topp : $scope.project.remote.topp,
                    initialcontext : $scope.project.remote.initialcontext
                })
                .then((updated) => {
                    updated.remote.ready = true;
                    return updated;
                });
        }

        // -------------------------------------------------------------------


        // ===================================================================
        // enables the testing view and the Scratch launch button
        // ===================================================================
        $scope.setProjectReady = function () {
            loggerService.debug('[ml4klanguage] setProjectReady');

            if ($scope.project.modeltype === 'toy') {
                saveToyLanguageModel()
                    .then((updated) => {
                        $scope.$applyAsync(() => {
                            $scope.phase = $scope.PHASES.TOY.READY;
                            $scope.project = updated;
                        });
                    })
                    .catch((err) => {
                        loggerService.error('[ml4klanguage] error saving model', err);
                        displayAlert('errors', 500, err);
                    });
            }
            else if ($scope.project.modeltype === 'small') {
                saveSmallLanguageModel()
                    .then((updated) => {
                        $scope.$applyAsync(() => {
                            $scope.phase = $scope.PHASES.SMALL.READY;
                            $scope.project = updated;
                        });
                    })
                    .catch((err) => {
                        loggerService.error('[ml4klanguage] error saving model', err);
                        displayAlert('errors', 500, err);
                    });
            }
            else if ($scope.project.modeltype === 'remote') {
                if (!$scope.project.remote.url || !$scope.project.remote.model) {
                    return;
                }

                saveRemoteLanguageModel()
                    .then((updated) => {
                        $scope.$applyAsync(() => {
                            $scope.phase = $scope.PHASES.REMOTE.READY;
                            $scope.project = updated;
                        });
                    })
                    .catch((err) => {
                        loggerService.error('[ml4klanguage] error saving remote model', err);
                        displayAlert('errors', 500, err);
                    });
            }
        };

        // -------------------------------------------------------------------





        //=====================================================================
        // LANGUAGE MODEL - testing
        //=====================================================================
        $scope.testModel = function () {
            if (!$scope.prompt.message || $scope.prompt.message.trim().length === 0 || $scope.generating || $scope.loading || $scope.reconfiguring) {
                return;
            }

            const prompt = $scope.prompt.message;

            loggerService.debug('[ml4klanguage] testModel', prompt);

            $scope.generating = true;
            $scope.testfeedbacknomatch = false;
            $scope.testfeedbackmoretokens = false;

            let submitFn;
            if ($scope.project.modeltype === 'toy') {
                submitFn = useToyLanguageModel(prompt);
            }
            else if ($scope.project.modeltype === 'small') {
                submitFn = useSmallLanguageModel(prompt);
            }
            else if ($scope.project.modeltype === 'remote') {
                submitFn = useRemoteLanguageModel(prompt);
            }

            submitFn
                .then(() => {
                    $scope.$applyAsync(() => {
                        $scope.generating = false;
                        $scope.textgenerated = true;
                    });
                })
                .catch((err) => {
                    loggerService.error('[ml4klanguage] error submitting prompt', err);

                    if ($scope.project.modeltype === 'small') {
                        displayAlert('errors', 500, {
                            message : (err.message || 'Something went wrong.') +
                                      ' Please refresh the page.'
                        });
                    }
                    else {
                        $scope.$applyAsync(() => {
                            $scope.generating = false;
                        });
                        displayAlert('errors', 500, err);
                    }
                });
        };



        //=====================================================================
        //  using the toy language model
        //=====================================================================

        const MAX_LENGTH = 500;

        $scope.shouldMerge = function (tok) {
            return ["'s", "'d", "."].includes(tok);
        };

        function combineTokens(alltokens) {
            return alltokens.reduce((acc, next) => {
                return acc + ($scope.shouldMerge(next) ? next : ' ' + next);
            });
        }

        function lookupBigrams(token0) {
            return analyzedCorpus.lookup([ token0 ]);
        }
        function lookupTrigrams(token0, token1) {
            return analyzedCorpus.lookup([ token0, token1 ]);
        }
        function lookupTetragrams(token0, token1, token2) {
            return analyzedCorpus.lookup([ token0, token1, token2 ]);
        }


        function getCandidateNgrams(allNgramsList) {
            const candidates = allNgramsList.filter((i) => i.cumprob <= $scope.project.toy.topp);
            return (candidates.length > 0) ?
                    // return the candidates that meet top-p
                    candidates :
                    // but if there aren't any, force the first option - unusual, but
                    //  otherwise it's difficult to generate anything with a small corpus
                    //  so focus on making something usable over being overly faithful
                    [ allNgramsList[0] ];

        }
        function computeCandidateProbabilities(candidates) {
            let total = 0.0;
            const computedCandidates = candidates.map((c) => {
                const val = Math.pow(c.count, 1 / $scope.project.toy.temperature);
                total += val;
                return { token : c.token, count : c.count, val };
            });
            return computedCandidates.map((c) => {
                return { token : c.token, count : c.count, prob : c.val / total };
            });
        }
        function selectCandidate(candidates) {
            const rand = Math.random();
            let cum = 0;
            for (const candidate of candidates) {
                cum += candidate.prob;
                if (rand < cum) {
                    return candidate;
                }
            }
            throw new Error('Failure to select next token');
        }
        function chooseNgram(allNgrams) {
            const candidates = getCandidateNgrams(allNgrams);
            const computedCandidates = computeCandidateProbabilities(candidates);
            return selectCandidate(computedCandidates);
        }

        function representAsText(tok) {
            if (tok === '<STOP>') {
                return '.';
            }
            else {
                return tok;
            }
        }

        function genToken(idx, nextToken, candidates, input) {
            return {
                idx,
                text : representAsText(nextToken.token),
                token : nextToken.token,
                count : nextToken.count,
                prob : Math.round(100 * nextToken.prob),
                options : candidates.count,
                candidates : candidates.next.length,
                input
            };
        }

        function runBigrams(generatedTokens, token0String) {
            let bigramCandidates = lookupBigrams(token0String);
            while (bigramCandidates.next.length > 0 && generatedTokens.length < MAX_LENGTH) {
                const nextToken = chooseNgram(bigramCandidates.next);
                generatedTokens.push(
                    genToken(
                        generatedTokens.length,
                        nextToken,
                        bigramCandidates,
                        combineTokens([ token0String ])));

                token0String = nextToken.token;
                bigramCandidates = lookupBigrams(token0String);
            }
        }
        function runTrigrams(generatedTokens, token0String, token1String) {
            let trigramCandidates = lookupTrigrams(token0String, token1String);
            while (trigramCandidates.next.length > 0 && generatedTokens.length < MAX_LENGTH) {
                const nextToken = chooseNgram(trigramCandidates.next);
                generatedTokens.push(
                    genToken(
                        generatedTokens.length,
                        nextToken,
                        trigramCandidates,
                        combineTokens([ token0String, token1String ])));

                token0String = token1String;
                token1String = nextToken.token;
                trigramCandidates = lookupTrigrams(token0String, token1String);
            }
        }
        function runTetragrams(generatedTokens, token0String, token1String, token2String) {
            let tetragramCandidates = lookupTetragrams(token0String, token1String, token2String);
            while (tetragramCandidates.next.length > 0 && generatedTokens.length < MAX_LENGTH) {
                const nextToken = chooseNgram(tetragramCandidates.next);
                generatedTokens.push(
                    genToken(
                        generatedTokens.length,
                        nextToken,
                        tetragramCandidates,
                        combineTokens([ token0String, token1String, token2String ])));

                token0String = token1String;
                token1String = token2String;
                token2String = nextToken.token;
                tetragramCandidates = lookupTetragrams(token0String, token1String, token2String);
            }
        }

        async function useToyLanguageModel(prompt) {
            $scope.hovertoken = undefined;
            $scope.hoverexplain = undefined;

            $scope.generatedtokens = [ { idx : 0, text : '...' } ];

            if ($scope.project.toy.ready && analyzedCorpus) {
                const promptTokens = prompt.trim().split(/\s+/);
                if (promptTokens.length < $scope.project.toy.ngrams) {
                    $scope.testfeedbackmoretokens = true;
                    return $q.resolve('');
                }
                const tokensNeededIdx = promptTokens.length - $scope.project.toy.ngrams;
                const tokensToSubmit = promptTokens.slice(tokensNeededIdx);
                const tokensToIgnore = promptTokens.slice(0, tokensNeededIdx).join(' ');

                const generatedTokens = [ { idx : 0, text : tokensToIgnore, prompt : true }, { idx : 1, text : tokensToSubmit.join(' '), prompt : true } ];

                if ($scope.project.toy.ngrams === 1) {
                    runBigrams(generatedTokens, tokensToSubmit[0]);
                }
                else if ($scope.project.toy.ngrams === 2) {
                    runTrigrams(generatedTokens, tokensToSubmit[0], tokensToSubmit[1]);
                }
                else if ($scope.project.toy.ngrams === 3) {
                    runTetragrams(generatedTokens, tokensToSubmit[0], tokensToSubmit[1], tokensToSubmit[2]);
                }
                else {
                    return $q.reject('Context window size not selected');
                }

                if (generatedTokens.length === 2) {
                    $scope.testfeedbacknomatch = true;
                    return $q.resolve('');
                }

                $scope.generatedtokens = generatedTokens;

                return $q.resolve();
            }
            return $q.reject('Model not ready');
        }



        $scope.setHoverToken = function (generatedTokensIdx) {
            if ($scope.generatedtokens[generatedTokensIdx].prompt) {
                // ignore prompt words - they were generated because the user provided them
                return;
            }
            $scope.hovertoken = generatedTokensIdx;
            $scope.hoverexplain = $scope.generatedtokens[generatedTokensIdx];
        };

        function useRagContext() {
            const initialcontext = getInitialContextFor($scope.project.modeltype === 'remote' ? 'remote' : 'small');
            return initialcontext &&
                   initialcontext.state === 'provide' &&
                   initialcontext.doc &&
                   initialcontext.doc.contents;
        }

        function startNewContext() {
            let systemPromptInsert = '';
            if (useRagContext()) {
                systemPromptInsert =
                    'You will be given additional context to help answer questions. ' +
//                    'Prioritize this context over outside knowledge. ';
                    'Answer only using the provided context. ';
            }
            return [
                {
                    role : 'system',
                    content :
                        'You are a friendly and supportive AI assistant for children. ' +
                        'Use simple, clear, and encouraging language. Keep responses short. ' +
                        'Avoid harmful, inappropriate, scary, or violent content. ' +
                        'Always be positive and constructive. Avoid sarcasm or harsh language. ' +
                        systemPromptInsert +
                        'Promote digital safety by reminding children not to share personal ' +
                        'information. Do not ask for personal information. If a child asks ' +
                        'something unsafe, gently guide them toward a trusted adult.'
                }
            ];
        }

        $scope.resetContextWindow = function () {
            $scope.generatedmessages = [];
        };

        $scope.stopGenerating = function () {
            if (remoteAbortController) {
                remoteAbortController.abort();
            }
            else if ($scope.webllmEngine) {
                $scope.webllmEngine.interruptGenerate();
            }
        };

        function scrollToNewMessage () {
            $timeout(() => {
                $scope.prompt.message = '';
                const messagesContainer = document.getElementById('smallmodelmessages');
                if (messagesContainer) {
                    messagesContainer.scrollTop = messagesContainer.scrollHeight;
                }
            }, 400);
        }

        async function useSmallLanguageModel(prompt) {
            if ($scope.generatedmessages.length === 0) {
                $scope.generatedmessages = startNewContext();
            }

            const ragPrompt = $scope.generatedmessages.length === 1 && useRagContext();

            $scope.generatedmessages.push({
                role : 'user',
                render : prompt,
                content : ragPrompt ?
                            "Question: " + prompt + "\n\nContext:\n" + $scope.project.slm.initialcontext.doc.contents :
                            prompt
            });
            scrollToNewMessage();

            try {
                if ($scope.project.slm.toolsenabled === true) {
                    await generateResponseUsingTools();
                }
                else {
                    await generateStreamedResponse();
                }
            }
            catch (err) {
                loggerService.error('[ml4klanguage] failure from small language model', err);
                $scope.generatedmessages = $scope.generatedmessages.filter((m) => !m.inprogress);

                if (err.message && err.message.includes('tokens exceed context window size') && $scope.generatedmessages.length > 1)
                {
                    if (ragPrompt) {
                        displayAlert('errors', err.status, { message : simplifyError(err.message) });
                    }
                    else {
                        // remove the messages from the failed attempt - the
                        //  user prompt just added, plus any tool calls made
                        //  before the failure
                        const promptIdx = $scope.generatedmessages.findLastIndex((m) => m.role === 'user');
                        if (promptIdx > 0) {
                            $scope.generatedmessages.splice(promptIdx);
                        }

                        if ($scope.generatedmessages.length > 1) {
                            // remove the oldest non-system message - an
                            //  assistant message requesting tool calls is
                            //  removed together with its tool results, as
                            //  the model cannot accept one without the other
                            let removeCount = 1;
                            if ($scope.generatedmessages[1].tool_calls) {
                                while ((1 + removeCount) < $scope.generatedmessages.length &&
                                       $scope.generatedmessages[1 + removeCount].role === 'tool')
                                {
                                    removeCount += 1;
                                }
                            }
                            $scope.generatedmessages.splice(1, removeCount);

                            // retry
                            loggerService.debug('[ml4klanguage] removed oldest conversation history to make space - retrying');
                            return useSmallLanguageModel(prompt);
                        }
                        else {
                            // there is no old conversation history that can
                            //  be removed to make space, so retrying with
                            //  the same prompt cannot help
                            displayAlert('errors', err.status, { message : simplifyError(err.message) });
                        }
                    }
                }
                else {
                    throw err;
                }
            }
        }

        async function useRemoteLanguageModel(prompt) {
            if (!$scope.project.remote || !$scope.project.remote.url || !$scope.project.remote.model) {
                throw new Error('Connect to an oMLX server and choose a model before sending a prompt.');
            }

            if ($scope.generatedmessages.length === 0) {
                $scope.generatedmessages = startNewContext();
            }

            const ragPrompt = $scope.generatedmessages.length === 1 && useRagContext();
            const initialcontext = getInitialContextFor('remote');
            $scope.generatedmessages.push({
                role : 'user',
                render : prompt,
                content : ragPrompt ?
                    'Question: ' + prompt + '\n\nContext:\n' + initialcontext.doc.contents :
                    prompt
            });
            scrollToNewMessage();

            const assistantMessageIdx = $scope.generatedmessages.push({
                role : 'assistant', content : '', render : '...', inprogress : true
            }) - 1;
            remoteAbortController = new $window.AbortController();

            $scope.$applyAsync(() => {
                $scope.streaming = true;
            });

            try {
                await remoteLanguageModelService.streamCompletion(
                    $scope.project.remote.url,
                    $scope.project.remote.model,
                    getMessagesPayload(),
                    $scope.project.remote.temperature,
                    $scope.project.remote.topp,
                    remoteAbortController.signal,
                    (delta) => {
                        $scope.$applyAsync(() => {
                            const message = $scope.generatedmessages[assistantMessageIdx];
                            message.content += delta;
                            message.render = message.content.replace(/\n/g, '<br>');
                        });
                    }
                );
            }
            catch (err) {
                if (!err || err.name !== 'AbortError') {
                    throw err;
                }
            }
            finally {
                $scope.$applyAsync(() => {
                    const message = $scope.generatedmessages[assistantMessageIdx];
                    if (message) {
                        if (message.content.length === 0) {
                            // A failed or interrupted request with no reply is not
                            // part of the conversation sent with the next prompt.
                            $scope.generatedmessages.splice(assistantMessageIdx - 1, 2);
                        }
                        else {
                            delete message.inprogress;
                        }
                    }
                    $scope.streaming = false;
                });
                remoteAbortController = undefined;
            }
        }

        // returns the conversation so far in the form needed for the model -
        //  WebLLM mutates the messages array that it is given (prepending its
        //  own system prompt) so a copy of the messages is always returned
        function getMessagesPayload(usingTools) {
            return $scope.generatedmessages
                .filter((m) => {
                    if (m.inprogress) {
                        return false;
                    }
                    // tool-calling exchanges are only submitted when tools
                    //  are enabled - no information is lost by leaving them
                    //  out, as the outcome of each exchange is repeated in
                    //  a regular assistant message
                    if (!usingTools && (m.tool_calls || m.role === 'tool')) {
                        return false;
                    }
                    return true;
                })
                .map((m) => {
                    const message = { role : m.role, content : m.content };
                    // WebLLM does not allow a custom system prompt to be used
                    //  with function calling (it needs the system prompt for
                    //  its own tool definitions) so when tools are being used
                    //  the system prompt is submitted as a user message instead
                    if (usingTools && message.role === 'system') {
                        message.role = 'user';
                    }
                    if (m.tool_calls) {
                        message.tool_calls = m.tool_calls;
                    }
                    if (m.tool_call_id) {
                        message.tool_call_id = m.tool_call_id;
                    }
                    return message;
                });
        }

        async function generateStreamedResponse() {
            const completion = await $scope.webllmEngine.chat.completions.create({
                stream: true,
                messages : getMessagesPayload(),
                top_p : $scope.project.slm.topp,
                temperature : $scope.project.slm.temperature
            });

            const nextMessageIdx = $scope.generatedmessages.push({
                role : 'assistant', content : '', render : '...', inprogress : true
            }) - 1;
            scrollToNewMessage();

            $scope.$applyAsync(() => {
                $scope.streaming = true;
            });
            try {
                for await (const chunk of completion) {
                    const curDelta = chunk.choices[0].delta.content;
                    if (curDelta) {
                        const formatted = curDelta.replace(/\n/g, '<br>');
                        $scope.$applyAsync(() => {
                            $scope.generatedmessages[nextMessageIdx].content += curDelta;
                            if ($scope.generatedmessages[nextMessageIdx].render === '...') {
                                $scope.generatedmessages[nextMessageIdx].render = formatted;
                            }
                            else {
                                $scope.generatedmessages[nextMessageIdx].render  += formatted;
                            }
                        });
                    }
                }
            }
            finally {
                $scope.$applyAsync(() => {
                    $scope.streaming = false;
                });
            }

            const finalMessage = await $scope.webllmEngine.getMessage();
            const response = finalMessage.replace(/\n/g, '<br>');

            loggerService.debug('[ml4klanguage] response', response);
            $scope.generatedmessages[nextMessageIdx].content = finalMessage;
            $scope.generatedmessages[nextMessageIdx].render = response;
            delete $scope.generatedmessages[nextMessageIdx].inprogress;
        }


        async function generateResponseUsingTools() {
            // function-calling models will almost always respond with a tool
            //  call when tools are provided (rather than ever deciding they
            //  are finished) so the number of model calls is capped to avoid 
            //  it looping forever
            const MAX_TOOL_CALLS = 10;

            // display a placeholder while the response is generated
            $scope.generatedmessages.push({
                role : 'assistant', content : '', render : '...', inprogress : true
            });
            scrollToNewMessage();

            let finalMessage = 'Sorry - I was not able to use tools to answer that.';

            for (let i = 0; i < MAX_TOOL_CALLS; i++) {
                const completion = await $scope.webllmEngine.chat.completions.create({
                    messages : getMessagesPayload(true),
                    top_p : $scope.project.slm.topp,
                    temperature : $scope.project.slm.temperature,
                    tools : getToolDefinitionsForModel(),
                    tool_choice : 'auto'
                });

                const choice = completion.choices[0];
                loggerService.debug('[ml4klanguage] tools response', choice);

                if (choice.finish_reason === 'length') {
                    // the context window filled before the model could
                    //  finish generating - display whatever was generated
                    //  before the cut-off, with an explanation of what
                    //  went wrong
                    loggerService.debug('[ml4klanguage] response truncated - context window full');
                    displayAlert('errors', 400, {
                        message : 'Your model ran out of room in its context window before it ' +
                                  'could finish responding. Try a shorter prompt, or increase ' +
                                  'the size of the context window.'
                    });
                    finalMessage = choice.message.content || '';
                    break;
                }

                if (choice.finish_reason !== 'tool_calls' ||
                    !choice.message.tool_calls ||
                    choice.message.tool_calls.length === 0)
                {
                    // regular text response - the model decided no tool
                    //  was needed to respond (never seen this happen!)
                    finalMessage = choice.message.content || '';
                    break;
                }

                // record the model's request to use tools
                //  (content can be null in a tool call response, but WebLLM
                //   requires message content to be a string)
                $scope.generatedmessages.push({
                    role : 'assistant',
                    content : choice.message.content || '',
                    tool_calls : choice.message.tool_calls
                });

                // run each of requested tool, adding the output to the
                //  messages so the model can use it
                let toolProblems = false;
                const toolResults = [];
                for (const toolCall of choice.message.tool_calls) {
                    const result = await runToolForModel(toolCall.function.name, toolCall.function.arguments);
                    loggerService.debug('[ml4klanguage] tool call',
                        toolCall.function.name, toolCall.function.arguments, result);

                    $scope.generatedmessages.push({
                        role : 'tool',
                        tool_call_id : toolCall.id,
                        content : result
                    });
                    toolResults.push(result);

                    if (result.startsWith('Error:')) {
                        toolProblems = true;
                    }
                }

                // trigger a digest so the tool activity is displayed while
                //  the conversation continues
                $scope.$applyAsync();
                scrollToNewMessage();

                // if all tools ran successfully, their output is used as the
                //  response (function-calling models will not reliably produce
                //  a final text response of their own)
                // if any tool reported a problem, loop again to give the model
                //  a chance to correct its tool request
                if (!toolProblems) {
                    finalMessage = toolResults.join('\n');
                    break;
                }
            }

            $scope.$applyAsync(() => {
                $scope.generatedmessages = $scope.generatedmessages.filter((m) => !m.inprogress);
                // nothing to display if the response was cut off before
                //  any text was generated
                if (finalMessage) {
                    $scope.generatedmessages.push({
                        role : 'assistant',
                        content : finalMessage,
                        render : finalMessage.replace(/\n/g, '<br>')
                    });
                }
            });
        }

        // describes available tools in OpenAI-style
        function getToolDefinitionsForModel() {
            return $scope.slmTools.map((tool) => {
                const properties = {};
                for (const param of tool.parameters) {
                    properties[param.name] = {
                        type : param.type.toLowerCase(),
                        description : param.description
                    };
                }
                return {
                    type : 'function',
                    function : {
                        name : tool.title,
                        description : tool.description,
                        parameters : {
                            type : 'object',
                            properties : properties,
                            required : tool.required
                        }
                    }
                };
            });
        }

        // runs a tool in response to a request from the model, where the
        //  arguments are provided as a JSON string
        // problems are returned as 'Error: ...' strings for the model to
        //  respond to, as exceptions would abort the conversation
        async function runToolForModel(name, argsjson) {
            const tool = $scope.slmTools.find((t) => t.title === name);
            if (!tool) {
                return 'Error: tool "' + name + '" not found. Available tools: ' +
                        $scope.slmTools.map((t) => t.title).join(', ');
            }
            try {
                const args = argsjson ? JSON.parse(argsjson) : {};
                for (const paramname of tool.required) {
                    if (!(paramname in args)) {
                        return 'Error: missing required parameter "' + paramname + '"';
                    }
                }
                // implementations can return a string or a promise of one
                return String(await tool.implementation(args));
            }
            catch (err) {
                return 'Error: ' + (err && err.message ? err.message : 'unable to run tool');
            }
        }


        /*
        $scope.debug = function (p) {
            return JSON.stringify(p, null, 4).replaceAll('    ', ' &nbsp; &nbsp;').replace(/\n/g, '<br>');
        };
        */

        function simplifyError(str) {
            const tooManyTokensErr = 'Consider shortening the prompt, or increase `context_window_size`, or using sliding window via `sliding_window_size`';
            if (str.includes(tooManyTokensErr)) {
                return str.replace(tooManyTokensErr,
                    useRagContext() ?
                        ' Try a shorter prompt and initial context, or increase the size of the context window' :
                        ' Try a shorter prompt or increase the size of the context window');
            }
            return str;
        }

        $scope.getController = function () {
            return vm;
        };
    }
}());
