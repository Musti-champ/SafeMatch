import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleGenAI } from "@google/genai";
import { playDialingSequence, playRingbackTone, playCallConnectedCue, playCallEndCue } from './audioSynth.ts';

// Make faceapi available globally
declare const faceapi: any;

// Simple hash function to get pseudo-random but consistent coordinates from a string
const generateCoords = (locationStr) => {
    if (!locationStr || typeof locationStr !== 'string') return null;
    let hash = 0;
    for (let i = 0; i < locationStr.length; i++) {
        const char = locationStr.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash |= 0; // Convert to 32bit integer
    }
    
    const x = (Math.abs(hash) % 80) + 10; // X between 10 and 90
    
    let hash2 = 0;
    for (let i = locationStr.length - 1; i >= 0; i--) {
        const char = locationStr.charCodeAt(i);
        hash2 = ((hash2 << 5) - hash2) + char;
        hash2 |= 0;
    }
    const y = (Math.abs(hash2) % 70) + 15; // Y between 15 and 85

    return { x, y };
};

const locationTimezoneMap = {
    'Prague, Czech Republic': 'Europe/Prague',
    'Lisbon, Portugal': 'Europe/Lisbon',
    'Marrakesh, Morocco': 'Africa/Casablanca',
    'Taipei, Taiwan': 'Asia/Taipei',
    'Buenos Aires, Argentina': 'America/Argentina/Buenos_Aires',
    'Ashburn, VA': 'America/New_York',
    'Dallas, TX': 'America/Chicago',
    'Los Angeles, CA': 'America/Los_Angeles',
    'Frankfurt, DE': 'Europe/Berlin',
    'London, UK': 'Europe/London',
    'Singapore': 'Asia/Singapore',
};

const getLocationTime = (locationStr) => {
    if (!locationStr || !locationTimezoneMap[locationStr]) {
        return null;
    }
    const timezone = locationTimezoneMap[locationStr];
    try {
        const date = new Date();
        const localTime = date.toLocaleTimeString('en-GB', {
            timeZone: timezone,
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        });
        const formatter = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone,
            timeZoneName: 'shortOffset',
        });
        const parts = formatter.formatToParts(date);
        const offsetPart = parts.find(part => part.type === 'timeZoneName');
        const offset = offsetPart ? offsetPart.value.replace('GMT', 'UTC') : '';

        return `${localTime} (${offset})`;
    } catch (e) {
        console.error(`Error formatting time for timezone ${timezone}:`, e);
        return null;
    }
};


const App = () => {
  const [caseFiles, setCaseFiles] = useState([]);
  const [selectedCase, setSelectedCase] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isFormVisible, setIsFormVisible] = useState(false);
  const [sortConfig, setSortConfig] = useState({ key: 'createdAt', direction: 'desc' });
  const [currentView, setCurrentView] = useState('list'); // 'list' or 'map'
  const [prepopulatedCaseData, setPrepopulatedCaseData] = useState(null);
  const [initialTrackerData, setInitialTrackerData] = useState(null);
  const [initialIntelData, setInitialIntelData] = useState(null);
  const [highlightedCaseId, setHighlightedCaseId] = useState(null);
  const [zoomToCoords, setZoomToCoords] = useState(null);

  useEffect(() => {
    // Load face-api models on startup
    const loadModels = async () => {
        const MODEL_URL = 'https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/models';
        console.log('Loading FaceAPI models...');
        await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
            faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
            faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
            faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
        ]);
        console.log('FaceAPI models loaded.');
    };
    loadModels();
  }, []);

  const handleSaveCaseFile = (newFile) => {
    const existingIndex = caseFiles.findIndex(c => c.caseId === newFile.caseId);
    
    if (existingIndex > -1) {
       // This is an update to an existing case, likely from an export
       const updatedCases = [...caseFiles];
       updatedCases[existingIndex] = { ...caseFiles[existingIndex], ...newFile };
       setCaseFiles(updatedCases);
    } else {
        // This is a new case
        const newCaseId = `CS-${Date.now()}`;
        const caseWithMeta = { ...newFile, caseId: newFile.caseId || newCaseId, createdAt: Date.now() };
        setCaseFiles([...caseFiles, caseWithMeta]);
    }

    setIsFormVisible(false); // Close modal on save
    setPrepopulatedCaseData(null); // Clear any prepopulated data
    alert('Case File Saved!');
  };

  const handleSelectCase = (file) => {
    setSelectedCase(file);
    setHighlightedCaseId(file.caseId);
  };
  
  const handleCloseDetail = () => {
    setSelectedCase(null);
  };

  const handleFormClose = () => {
    setIsFormVisible(false);
    setPrepopulatedCaseData(null);
  };

  const handleExportToCaseFile = (data) => {
    setPrepopulatedCaseData(data);
    setIsFormVisible(true);
  };

  const handlePushToTracking = (identifier) => {
    if (identifier && identifier.value) {
        setInitialTrackerData(identifier);
        document.querySelector('.global-tracker-panel')?.scrollIntoView({ behavior: 'smooth' });
    } else {
        alert("No trackable identifier found in the results.");
    }
  };

  const handlePushToIntel = (identifier) => {
    setInitialIntelData(identifier);
    document.querySelector('.intelligence-panel')?.scrollIntoView({ behavior: 'smooth' });
  };
  
  const handleShowOnMap = (file) => {
    const coords = generateCoords(file.lastKnownLocation);
    if (coords) {
        setCurrentView('map');
        setHighlightedCaseId(file.caseId);
        setZoomToCoords(coords);
        // Remove the zoom effect after animation completes
        setTimeout(() => setZoomToCoords(null), 2500);
    } else {
        alert("Subject has no last known location to display on map.");
    }
  };


  const filteredCases = caseFiles.filter(file => 
    file.subjectName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (file.alias && file.alias.toLowerCase().includes(searchQuery.toLowerCase())) ||
    file.caseId.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const sortedAndFilteredCases = useMemo(() => {
    let sortableItems = [...filteredCases];
    if (sortConfig.key) {
        sortableItems.sort((a, b) => {
            const valA = a[sortConfig.key];
            const valB = b[sortConfig.key];

            if (valA === null || valA === undefined) return 1;
            if (valB === null || valB === undefined) return -1;
            
            if (valA < valB) {
                return sortConfig.direction === 'asc' ? -1 : 1;
            }
            if (valA > valB) {
                return sortConfig.direction === 'asc' ? 1 : -1;
            }
            return 0;
        });
    }
    return sortableItems;
  }, [filteredCases, sortConfig]);

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };


  return (
    <div>
      <header className="header">
        <h1>ASSIGNMENT TRACKER 2.0</h1>
        <h2>PRIMATECH</h2>
      </header>
      <main className="main-layout">
        {selectedCase ? (
          <CaseDetail caseFile={selectedCase} onClose={handleCloseDetail} />
        ) : (
          <>
            <div>
              <div className="dashboard-header">
                  <div className="search-container">
                      <input 
                          type="text" 
                          placeholder="Search by Name, Alias, or ID..."
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          className="search-input"
                      />
                  </div>
                  <div className="view-toggle">
                      <button 
                          onClick={() => setCurrentView('list')} 
                          className={currentView === 'list' ? 'active' : ''}
                          aria-pressed={currentView === 'list'}
                      >
                          List
                      </button>
                      <button 
                          onClick={() => setCurrentView('map')} 
                          className={currentView === 'map' ? 'active' : ''}
                          aria-pressed={currentView === 'map'}
                      >
                          Map
                      </button>
                  </div>
                  <button onClick={() => setIsFormVisible(true)}>+ Create New Case</button>
              </div>
              {currentView === 'list' ? (
                <CaseFilesList 
                  caseFiles={sortedAndFilteredCases} 
                  onSelectCase={handleSelectCase}
                  onSort={handleSort}
                  sortConfig={sortConfig}
                  highlightedCaseId={highlightedCaseId}
                  onShowOnMap={handleShowOnMap}
                  onHighlightCase={setHighlightedCaseId}
                />
              ) : (
                <MapView 
                  caseFiles={sortedAndFilteredCases} 
                  onSelectCase={handleSelectCase}
                  highlightedCaseId={highlightedCaseId}
                  onHighlightCase={setHighlightedCaseId}
                  zoomToCoords={zoomToCoords}
                />
              )}
            </div>
            <GlobalTracker 
              initialVector={initialTrackerData}
              onPushToIntel={handlePushToIntel}
              onExportToCaseFile={handleExportToCaseFile}
            />
            <IntelligenceGathering 
              caseFiles={caseFiles} 
              onExportToCaseFile={handleExportToCaseFile}
              onPushToTracking={handlePushToTracking}
              initialData={initialIntelData}
            />
          </>
        )}
      </main>
      {isFormVisible && (
        <div className="modal-overlay">
          <div className="modal-content">
            <CaseFileForm onSave={handleSaveCaseFile} initialData={prepopulatedCaseData} />
            <button className="modal-close-btn" onClick={handleFormClose}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
};


const IntelligenceGathering = ({ caseFiles, onExportToCaseFile, onPushToTracking, initialData }) => {
    const [activeTab, setActiveTab] = useState('image');
    
    // Image Analysis State
    const [imageSrc, setImageSrc] = useState(null);
    const [imageResult, setImageResult] = useState(null);
    const [isImageProcessing, setIsImageProcessing] = useState(false);
    const [imageLog, setImageLog] = useState([]);
    const faceMatcherRef = useRef(null);

    // OSINT State
    const [osintQuery, setOsintQuery] = useState({ name: '', handle: ''});
    const [osintLog, setOsintLog] = useState([]);
    const [osintResult, setOsintResult] = useState(null);
    const [isOsintProcessing, setIsOsintProcessing] = useState(false);
    const [isDeepCrawling, setIsDeepCrawling] = useState(false);
    
    // Mobile Number State
    const [mobileQuery, setMobileQuery] = useState('');
    const [mobileLog, setMobileLog] = useState([]);
    const [mobileResult, setMobileResult] = useState(null);
    const [isMobileProcessing, setIsMobileProcessing] = useState(false);

    const intervalRef = useRef<number>(null);

    useEffect(() => {
        // Pre-build the face matcher for image analysis
        const createFaceMatcher = async () => {
            if (caseFiles.length === 0) {
                faceMatcherRef.current = null;
                return;
            }
            const labeledFaceDescriptors = await Promise.all(
                caseFiles
                .filter(file => file.faceDescriptor)
                .map(async file => {
                    const descriptorArray = new Float32Array(Object.values(file.faceDescriptor));
                    return new faceapi.LabeledFaceDescriptors(file.caseId, [descriptorArray])
                })
            );
            if (labeledFaceDescriptors.length > 0) {
                faceMatcherRef.current = new faceapi.FaceMatcher(labeledFaceDescriptors, 0.55);
            } else {
                faceMatcherRef.current = null;
            }
        };
        createFaceMatcher();
    }, [caseFiles]);

    useEffect(() => {
        if (initialData) {
            const { type, value } = initialData;
            if (type === 'Mobile Number') {
                setActiveTab('mobile');
                setMobileQuery(value);
            } else if (['Social Media', 'Email', 'IP Address'].includes(type)) {
                setActiveTab('osint');
                setOsintQuery({ name: '', handle: value });
            }
        }
    }, [initialData]);
    
    const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            const reader = new FileReader();
            reader.onload = (event) => {
                setImageSrc(event.target.result as string);
                setImageResult(null); // Clear previous results
            };
            reader.readAsDataURL(e.target.files[0]);
        }
    };
    
    const simulateOsintFromImage = (descriptor) => {
        const logMessages = [
            `[FACIAL] Vector signature captured. No local match.`,
            `[AI] Initiating reverse image correlation search...`,
            `[API] Querying public records & social media...`,
            `[DB] Cross-referencing with known data leaks... Potential match found.`,
            `[AI] Compiling new identity profile...`,
            `[AI] SCAN COMPLETE. Dossier generated.`
        ];
        
        let i = 0;
        intervalRef.current = window.setInterval(() => {
            if (i < logMessages.length) {
                setImageLog(prev => [logMessages[i], ...prev]);
                i++;
            } else {
                clearInterval(intervalRef.current);
                const mockData = generateMockIdentity();
                setImageResult({ status: 'new_identity', data: mockData, descriptor: descriptor });
                setIsImageProcessing(false);
            }
        }, 700);
    }

    const handleAnalyzeImage = async () => {
        if (!imageSrc) return;
        setIsImageProcessing(true);
        setImageResult(null);
        setImageLog([]);
        if (intervalRef.current) clearInterval(intervalRef.current);

        const imgEl = document.createElement('img');
        imgEl.src = imageSrc;
        imgEl.onload = async () => {
            const detection = await faceapi.detectSingleFace(imgEl, new faceapi.TinyFaceDetectorOptions())
                .withFaceLandmarks().withFaceDescriptor();

            if (detection && faceMatcherRef.current) {
                const bestMatch = faceMatcherRef.current.findBestMatch(detection.descriptor);
                const matchedCase = caseFiles.find(c => c.caseId === bestMatch.label);
                if (matchedCase && bestMatch.distance < 0.55) {
                    setImageResult({ status: 'match_found', data: matchedCase, descriptor: detection.descriptor });
                    setIsImageProcessing(false);
                } else {
                    simulateOsintFromImage(detection.descriptor);
                }
            } else if (detection) {
                 simulateOsintFromImage(detection.descriptor);
            } else {
                setImageResult({ status: 'no_face_detected', data: null });
                setIsImageProcessing(false);
            }
        };
    };
    
    const handleOsintScan = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (!osintQuery.name && !osintQuery.handle) {
            alert("Full Name or Identifier is required for OSINT scan.");
            return;
        }
        setIsOsintProcessing(true);
        setIsDeepCrawling(false);
        setOsintResult(null);
        setOsintLog([]);

        const target = osintQuery.handle || osintQuery.name;
        const isEmailSearch = !!osintQuery.handle && osintQuery.handle.includes('@');
        const isHandleSearch = !!osintQuery.handle && !isEmailSearch;
        
        const findMobile = Math.random() > 0.3; // 70% chance to find mobile number

        let logMessages = [];

        if (isEmailSearch) {
            const baseEmailLogs = [
                `[AI] Initiating deep web scan for email: "${target}"...`,
                `[DB] Cross-referencing email with known data leaks & breach compilations...`,
                `[API] Querying carrier databases for linked subscriber info...`,
                `[AI] Analyzing social profiles for contact info...`,
            ];
    
            if (findMobile) {
                logMessages = [
                    ...baseEmailLogs,
                    `[SYS] SUCCESS: Associated mobile number discovered via carrier lookup.`,
                    `[AI] Compiling dossier...`,
                    `[AI] SCAN COMPLETE. Identity profile generated.`
                ];
            } else {
                logMessages = [
                    ...baseEmailLogs,
                    `[SYS] No direct mobile number match found in carrier DBs.`,
                    `[AI] Pivoting to hardware analysis. Correlating device IDs from app store receipts & login metadata...`,
                    `[SYS] SUCCESS: Associated device IMEI discovered.`,
                    `[AI] Compiling dossier...`,
                    `[AI] SCAN COMPLETE. Identity profile generated.`
                ];
            }
        } else if (isHandleSearch) {
             logMessages = [
                `[AI] Initiating social media crawl for handle: "${target}"...`,
                `[API] Querying known social platforms (X, Insta, Meta)...`,
                `[CRAWLER] Analyzing follower network & mutual connections...`,
                `[AI] Scraping geotagged posts and image metadata for a physical footprint...`,
                `[DB] Cross-referencing handle with known data leaks... MATCH FOUND.`,
                `[SYS] SUCCESS: Physical device fingerprint discovered via metadata correlation.`,
                `[AI] Compiling dossier...`,
                `[AI] SCAN COMPLETE. Awaiting operator command.`
            ];
        } else { // Name-only search
            logMessages = [
                `[AI] Initiating deep web crawl for name: "${target}"...`,
                `[AI] Accessing encrypted networks & forums...`,
                `[AI] Cross-referencing social media footprints...`,
                `[AI] Bypassing CAPTCHA on data broker sites...`,
                `[AI] Analyzing metadata from known associates...`,
                `[AI] Compiling dossier...`,
                `[AI] SCAN COMPLETE. Identity profile generated.`
            ];
        }
        
        let i = 0;
        intervalRef.current = window.setInterval(() => {
            if (i < logMessages.length) {
                setOsintLog(prev => [logMessages[i], ...prev]);
                i++;
            } else {
                clearInterval(intervalRef.current);
                let mockData: { [key: string]: any } = generateMockIdentity(osintQuery.name, osintQuery.handle);
                
                // For email or handle searches, always find a trackable identifier
                if (isEmailSearch || isHandleSearch) {
                    if (findMobile) {
                        mockData.mobileNumber = `1-555-${String(Math.floor(100 + Math.random() * 900)).padStart(3, '0')}-${String(Math.floor(1000 + Math.random() * 9000)).padStart(4, '0')}`;
                    } else {
                        mockData.imei = `${Math.floor(1000000 + Math.random() * 9000000)}${Math.floor(10000000 + Math.random() * 90000000)}`;
                    }
                }

                // Add IP discovery for email searches
                if (isEmailSearch) {
                    mockData.ipAddress = `${Math.floor(Math.random() * 223) + 1}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
                }

                setOsintResult({ status: 'complete', data: mockData });
                setIsOsintProcessing(false);
            }
        }, 800);
    };
    
    const startDeepCrawl = (identifier) => {
        setIsDeepCrawling(true);
        setOsintLog([]); // Clear the log for new messages

        const logMessages = [
            `[SAT-UPLINK] Requesting satellite uplink for ${identifier.type}: ${identifier.value}...`,
            `[SAT-NET] Tasking ORION-7 satellite for signal acquisition...`,
            `[SIG-ACQ] Acquiring target device handshake... Encryption layer detected.`,
            `[AI-DECRYPT] Applying quantum decryption algorithm... SUCCESS.`,
            `[GEO-LOCK] Triangulating signal via multi-satellite correlation...`,
            `[SYS] PERSISTENT LOCK ACHIEVED. Pushing live feed to Global Tracker.`
        ];
        
        let i = 0;
        if (intervalRef.current) clearInterval(intervalRef.current);
        intervalRef.current = window.setInterval(() => {
            if (i < logMessages.length) {
                setOsintLog(prev => [logMessages[i], ...prev]);
                i++;
            } else {
                clearInterval(intervalRef.current);
                setIsDeepCrawling(false);
                // The actual push to tracker
                onPushToTracking({ ...identifier, type: 'Satellite Uplink' });
            }
        }, 900);
    };


    const handleMobileScan = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (!mobileQuery) {
            alert("Mobile number is required.");
            return;
        }
        setIsMobileProcessing(true);
        setMobileResult(null);
        setMobileLog([]);

        const logMessages = [
            `[NET] Pinging number: ${mobileQuery}...`,
            `[DB] Accessing Global Carrier Database...`,
            `[API] Querying Truecaller for CID... MATCH FOUND.`,
            `[AI] Correlating data points & social profiles...`,
            `[SAT] Acquiring last known tower location...`,
            `[SYS] ANALYSIS COMPLETE. Profile generated.`
        ];
        
        let i = 0;
        intervalRef.current = window.setInterval(() => {
            if (i < logMessages.length) {
                setMobileLog(prev => [logMessages[i], ...prev]);
                i++;
            } else {
                clearInterval(intervalRef.current);
                const mockData = generateMockIdentity();
                setMobileResult({ 
                    status: 'complete', 
                    data: {
                        ...mockData,
                        subjectPhoto: `https://i.pravatar.cc/150?u=${mobileQuery}`,
                        mobileNumber: mobileQuery,
                        carrier: ['OmniTel', 'VeriCom', 'Global-T'][Math.floor(Math.random() * 3)],
                    } 
                });
                setIsMobileProcessing(false);
            }
        }, 700);
    };

    const generateMockIdentity = (name = "Jane Doe", handle = "Unknown") => {
        const firstNames = ["Anya", "Mikhail", "Sasha", "Dimitri", "Elena"];
        const lastNames = ["Volkov", "Petrov", "Ivanova", "Sokolov", "Orlov"];
        const occupations = ["Data Broker", "Ex-Military", "Cybersecurity Analyst", "Smuggler", "Arms Dealer"];
        const locations = ["Prague, Czech Republic", "Lisbon, Portugal", "Marrakesh, Morocco", "Taipei, Taiwan", "Buenos Aires, Argentina"];
        
        const randomName = name === "Jane Doe" ? `${firstNames[Math.floor(Math.random() * firstNames.length)]} ${lastNames[Math.floor(Math.random() * lastNames.length)]}` : name;

        return {
            subjectName: randomName,
            alias: handle !== "Unknown" ? handle : `${randomName.split(' ')[0].toLowerCase()}${Math.floor(Math.random() * 100)}`,
            occupation: occupations[Math.floor(Math.random() * occupations.length)],
            lastKnownLocation: locations[Math.floor(Math.random() * locations.length)],
            personalOrigins: `Subject maintains a very low digital profile. Footprints suggest activity in encrypted forums related to ${occupations[Math.floor(Math.random() * occupations.length)].toLowerCase()}. Considered highly elusive.`
        };
    };

    const handleExport = (result) => {
        let exportData = { ...result.data };
        if (result.descriptor) {
            exportData.faceDescriptor = result.descriptor;
        }
        if (imageSrc && activeTab === 'image') {
            exportData.subjectPhoto = imageSrc;
        }
        onExportToCaseFile(exportData);
    };
    
    const getIdentifierFromResult = (result) => {
        const data = result.data;
        if (!data) return null;
        if (data.mobileNumber) return { type: 'Mobile Number', value: data.mobileNumber };
        if (data.imei) return { type: 'IMEI', value: data.imei };
        if (data.ipAddress) return { type: 'IP Address', value: data.ipAddress };
        return null;
    }

    const isCellularIdentifier = (identifier) => {
        return identifier && (identifier.type === 'Mobile Number' || identifier.type === 'IMEI');
    }

    return (
      <section className="panel intelligence-panel" aria-labelledby="intel-title">
        <div id="intel-title" className="panel-header">Intelligence Gathering</div>
        <div className="intel-tabs">
          <button className={activeTab === 'image' ? 'active' : ''} onClick={() => setActiveTab('image')}>Image Analysis</button>
          <button className={activeTab === 'osint' ? 'active' : ''} onClick={() => setActiveTab('osint')}>OSINT Search</button>
          <button className={activeTab === 'mobile' ? 'active' : ''} onClick={() => setActiveTab('mobile')}>Mobile Number</button>
        </div>
        <div className="intel-content">
          {activeTab === 'image' && (
            <div className="intel-image-tab">
              <div className="intel-image-controls">
                <div className="image-upload-area">
                  <input type="file" id="imageUpload" accept="image/*" onChange={handleImageUpload} />
                  <label htmlFor="imageUpload">
                    {imageSrc ? <img src={imageSrc} alt="Uploaded preview" /> : <span>+ Upload Image for Analysis</span>}
                  </label>
                </div>
                <button onClick={handleAnalyzeImage} disabled={!imageSrc || isImageProcessing}>
                    {isImageProcessing ? 'Analyzing...' : 'Analyze Image'}
                </button>
              </div>
              <div className="intel-results-area">
                 {isImageProcessing && !imageResult ? (
                    <div className="tracking-log">
                        <div className="log-header">IMAGE ANALYSIS LOG</div>
                        <div className="log-entries">
                           {imageLog.length === 0 && <p className="processing-indicator" style={{animation: 'none', textAlign: 'left'}}>PERFORMING FACIAL RECOGNITION SCAN...</p>}
                           {imageLog.map((entry, i) => <p key={i}>{entry}</p>)}
                        </div>
                    </div>
                 ) : imageResult ? (
                    <div className="intel-result-card">
                       {imageResult.status === 'match_found' && <h3>MATCH FOUND IN DATABASE</h3>}
                       {imageResult.status === 'new_identity' && <h3>NEW IDENTITY DETECTED</h3>}
                       {imageResult.status === 'no_face_detected' && <h3>NO FACE DETECTED IN IMAGE</h3>}
                       {imageResult.data && (
                         <>
                            <p><strong>Name:</strong> {imageResult.data.subjectName}</p>
                            <p><strong>Alias:</strong> {imageResult.data.alias || 'N/A'}</p>
                            <p><strong>Last Location:</strong> {imageResult.data.lastKnownLocation || 'N/A'}</p>
                            {imageResult.data.lastKnownLocation && getLocationTime(imageResult.data.lastKnownLocation) &&
                                <p><strong>Local Time:</strong> {getLocationTime(imageResult.data.lastKnownLocation)}</p>
                            }
                            <div className="intel-result-actions">
                                <button onClick={() => onPushToTracking(getIdentifierFromResult(imageResult))} disabled={!getIdentifierFromResult(imageResult)}>Push to Tracking</button>
                                <button onClick={() => handleExport(imageResult)}>Export to Case File</button>
                            </div>
                         </>
                       )}
                    </div>
                 ) : (
                    <p style={{color: 'var(--border-color)'}}>Awaiting image analysis.</p>
                 )}
              </div>
            </div>
          )}
          {activeTab === 'osint' && (
            <div className="intel-osint-tab">
              <form className="intel-osint-form" onSubmit={handleOsintScan}>
                <div className="form-group">
                  <label htmlFor="osintName">Full Name (Optional)</label>
                  <input type="text" id="osintName" value={osintQuery.name} onChange={e => setOsintQuery({...osintQuery, name: e.target.value})} placeholder="e.g., John Smith"/>
                </div>
                <div className="form-group">
                  <label htmlFor="osintHandle">Identifier (Handle, Email)</label>
                  <input type="text" id="osintHandle" value={osintQuery.handle} onChange={e => setOsintQuery({...osintQuery, handle: e.target.value})} placeholder="e.g., @handle or name@email.com"/>
                </div>
                <button type="submit" disabled={isOsintProcessing || isDeepCrawling}>
                    {isOsintProcessing ? 'Scanning...' : 'Begin OSINT Scan'}
                </button>
              </form>
              <div className="intel-osint-log-results">
                <div className="osint-log tracking-log">
                    <div className="log-header">{isDeepCrawling ? 'SATELLITE UPLINK LOG' : 'AI-OSINT SCAN LOG'}</div>
                    <div className="log-entries">
                       {osintLog.length === 0 && !isOsintProcessing && <p>Awaiting scan initiation...</p>}
                       {osintLog.map((entry, i) => <p key={i}>{entry}</p>)}
                    </div>
                </div>
                <div className="intel-results-area">
                    {(isOsintProcessing || isDeepCrawling) && <div className="processing-indicator">{isDeepCrawling ? 'ACQUIRING SIGNAL LOCK...' : 'AI IS CRAWLING THE WEB...'}</div>}
                    {osintResult && (
                        <div className="intel-result-card">
                            <h3>DOSSIER COMPILED</h3>
                            <p><strong>Name:</strong> {osintResult.data.subjectName}</p>
                            <p><strong>Alias:</strong> {osintResult.data.alias}</p>
                            {osintResult.data.mobileNumber && <p><strong>Discovered Mobile:</strong> {osintResult.data.mobileNumber}</p>}
                            {osintResult.data.imei && <p><strong>Discovered IMEI:</strong> {osintResult.data.imei}</p>}
                            {osintResult.data.ipAddress && <p><strong>Discovered IP:</strong> {osintResult.data.ipAddress}</p>}
                            <p><strong>Occupation:</strong> {osintResult.data.occupation}</p>
                            <p><strong>Last Location:</strong> {osintResult.data.lastKnownLocation || 'N/A'}</p>
                            {osintResult.data.lastKnownLocation && getLocationTime(osintResult.data.lastKnownLocation) &&
                                <p><strong>Local Time:</strong> {getLocationTime(osintResult.data.lastKnownLocation)}</p>
                            }
                             <div className="intel-result-actions">
                                {isCellularIdentifier(getIdentifierFromResult(osintResult)) ? (
                                    <button className="uplink-btn" onClick={() => startDeepCrawl(getIdentifierFromResult(osintResult))} disabled={isDeepCrawling}>
                                        {isDeepCrawling ? 'Tasking...' : 'Request Satellite Uplink'}
                                    </button>
                                ) : (
                                    <button onClick={() => onPushToTracking(getIdentifierFromResult(osintResult))} disabled={!getIdentifierFromResult(osintResult) || isDeepCrawling}>
                                        Push to Tracking
                                    </button>
                                )}
                                <button onClick={() => handleExport(osintResult)}>Export to Case File</button>
                            </div>
                        </div>
                    )}
                </div>
              </div>
            </div>
          )}
          {activeTab === 'mobile' && (
            <div className="intel-mobile-tab">
               <form className="intel-mobile-form" onSubmit={handleMobileScan}>
                 <div className="form-group">
                   <label htmlFor="mobileNumber">Mobile Number</label>
                   <input type="tel" id="mobileNumber" value={mobileQuery} onChange={e => setMobileQuery(e.target.value)} placeholder="e.g., 1-555-123-4567" required/>
                 </div>
                 <button type="submit" disabled={isMobileProcessing}>
                     {isMobileProcessing ? 'Analyzing...' : 'Analyze Number'}
                 </button>
               </form>
               <div className="intel-mobile-log-results">
                  <div className="mobile-log tracking-log">
                      <div className="log-header">NETWORK ANALYSIS LOG</div>
                      <div className="log-entries">
                        {mobileLog.length === 0 && !isMobileProcessing && <p>Awaiting analysis...</p>}
                        {mobileLog.map((entry, i) => <p key={i}>{entry}</p>)}
                      </div>
                  </div>
                  <div className="intel-results-area">
                      {isMobileProcessing && !mobileResult && <div className="processing-indicator">ANALYZING SIGNAL...</div>}
                      {mobileResult && (
                          <div className="intel-result-card">
                              <h3>PROFILE GENERATED</h3>
                              {mobileResult.data.subjectPhoto && <img src={mobileResult.data.subjectPhoto} alt="Subject" className="intel-result-photo" />}
                              <p><strong>Name:</strong> {mobileResult.data.subjectName}</p>
                              <p><strong>Carrier:</strong> {mobileResult.data.carrier}</p>
                              <p><strong>Location:</strong> {mobileResult.data.lastKnownLocation}</p>
                              {mobileResult.data.lastKnownLocation && getLocationTime(mobileResult.data.lastKnownLocation) &&
                                <p><strong>Local Time:</strong> {getLocationTime(mobileResult.data.lastKnownLocation)}</p>
                              }
                              <div className="intel-result-actions">
                                  {isCellularIdentifier(getIdentifierFromResult(mobileResult)) ? (
                                    <button className="uplink-btn" onClick={() => startDeepCrawl(getIdentifierFromResult(mobileResult))} disabled={isDeepCrawling}>
                                        {isDeepCrawling ? 'Tasking...' : 'Request Satellite Uplink'}
                                    </button>
                                   ) : (
                                    <button onClick={() => onPushToTracking(getIdentifierFromResult(mobileResult))} disabled={!getIdentifierFromResult(mobileResult)}>
                                        Push to Tracking
                                    </button>
                                   )}
                                  <button onClick={() => handleExport(mobileResult)}>Export to Case File</button>
                              </div>
                          </div>
                      )}
                  </div>
               </div>
            </div>
          )}
        </div>
      </section>
    );
};

const NetworkPathVisualizer = ({ path }) => {
    if (!path || path.length < 2) {
        return (
            <div className="network-path-placeholder">
                AWAITING NETWORK PATH...
            </div>
        );
    }

    const nodeSpacing = 100 / (path.length + 1);

    const nodes = path.map((node, i) => ({
        ...node,
        cx: (i + 1) * nodeSpacing,
        cy: 25 + (Math.random() - 0.5) * 5, // Add slight vertical jitter
    }));

    const pathString = nodes.map((node, i) => `${i === 0 ? 'M' : 'L'} ${node.cx} ${node.cy}`).join(' ');

    // Create a key that changes with the path to force re-animation
    const animationKey = path.map(p => p.name).join('-');

    return (
        <svg className="network-path-visualizer" viewBox="0 0 100 50" preserveAspectRatio="xMidYMid meet">
            {/* Connection Lines */}
            {nodes.slice(1).map((node, i) => (
                <line
                    key={`line-${i}`}
                    x1={nodes[i].cx}
                    y1={nodes[i].cy}
                    x2={node.cx}
                    y2={node.cy}
                    className="path-line"
                />
            ))}

            {/* Nodes */}
            {nodes.map((node, i) => (
                <g key={`node-${i}`}>
                    <circle cx={node.cx} cy={node.cy} r="3" className={`network-node node-${node.type}`} />
                    <text x={node.cx} y={node.cy - 5} className="node-label">{node.name}</text>
                    <text x={node.cx} y={node.cy + 7} className="node-type-label">{node.type.replace('_', ' ')}</text>
                </g>
            ))}

            {/* Ping Animation */}
            <circle key={animationKey} cx="0" cy="0" r="1.5" className="ping-dot">
                <animateMotion
                    dur="1.5s"
                    begin="0s"
                    fill="freeze"
                    path={pathString}
                    repeatCount="1"
                />
            </circle>
        </svg>
    );
};


const GlobalTracker = ({ initialVector, onPushToIntel, onExportToCaseFile }) => {
    const [trackingType, setTrackingType] = useState('IMEI');
    const [trackingInput, setTrackingInput] = useState('');
    const [activeIdentifier, setActiveIdentifier] = useState(null);
    const [log, setLog] = useState([]);
    const [targetPos, setTargetPos] = useState({ x: 50, y: 50 });
    const [locationHistory, setLocationHistory] = useState([]);
    const [accuracyRadius, setAccuracyRadius] = useState(0);
    const [droneState, setDroneState] = useState(null);
    const [droneSession, setDroneSession] = useState<any>(null);
    const [ipDetails, setIpDetails] = useState(null);
    const [signalDetails, setSignalDetails] = useState(null);
    const [imeiDetails, setImeiDetails] = useState(null);
    const [imeiSessionId, setImeiSessionId] = useState<string | null>(null);
    const [callSession, setCallSession] = useState<any>(null);
    const [isAudioMuted, setIsAudioMuted] = useState(false);
    const [showTargetCoords, setShowTargetCoords] = useState(false);
    const prevCallStateRef = useRef<string>('DIALING');
    const [networkPath, setNetworkPath] = useState([]);
    const intervalRef = useRef<number>(null);
    const aiRef = useRef(null);

    const computeRealCoordinates = (x: number, y: number) => {
        let baseLat = 38.8951; // Washington DC default
        let baseLon = -77.0364;

        if (callSession?.country === 'United Kingdom' || ipDetails?.location?.includes('London')) {
            baseLat = 51.5074;
            baseLon = -0.1278;
        } else if (ipDetails?.location?.includes('Los Angeles') || ipDetails?.location?.includes('CA') || (activeIdentifier?.value && activeIdentifier.value.includes('415'))) {
            baseLat = 37.7749;
            baseLon = -122.4194;
        } else if (ipDetails?.location?.includes('Dallas') || ipDetails?.location?.includes('TX')) {
            baseLat = 32.7767;
            baseLon = -96.7970;
        } else if (activeIdentifier?.value && activeIdentifier.value.includes('212')) {
            baseLat = 40.7128;
            baseLon = -74.0060;
        }

        const lat = baseLat + ((50 - y) * 0.0008);
        const lon = baseLon + ((x - 50) * 0.0010);

        const latDeg = Math.floor(Math.abs(lat));
        const latMin = Math.floor((Math.abs(lat) - latDeg) * 60);
        const latSec = (((Math.abs(lat) - latDeg) * 60 - latMin) * 60).toFixed(1);
        const latDir = lat >= 0 ? 'N' : 'S';

        const lonDeg = Math.floor(Math.abs(lon));
        const lonMin = Math.floor((Math.abs(lon) - lonDeg) * 60);
        const lonSec = (((Math.abs(lon) - lonDeg) * 60 - lonMin) * 60).toFixed(1);
        const lonDir = lon >= 0 ? 'E' : 'W';

        const dms = `${latDeg}°${latMin}'${latSec}"${latDir} ${lonDeg}°${lonMin}'${lonSec}"${lonDir}`;
        const decimal = `${Math.abs(lat).toFixed(5)}° ${latDir}, ${Math.abs(lon).toFixed(5)}° ${lonDir}`;
        const zoneNum = Math.floor((lon + 180) / 6) + 1;
        const mgrs = `${zoneNum}S UJ ${Math.floor(Math.abs(x * 943 + 1200) % 90000 + 10000)} ${Math.floor(Math.abs(y * 871 + 3400) % 90000 + 10000)}`;

        return {
            lat,
            lon,
            decimal,
            dms,
            mgrs,
            gridX: x.toFixed(2),
            gridY: y.toFixed(2),
            elevationMeters: Math.floor(25 + ((x + y) * 0.4)),
        };
    };

    const baseStations = [
        { id: 'TWR-A12', x: 20, y: 25 },
        { id: 'TWR-B24', x: 80, y: 30 },
        { id: 'TWR-C18', x: 45, y: 80 },
        { id: 'TWR-D09', x: 75, y: 75 },
        { id: 'SAT-alpha', x: 92, y: 88 },
    ];
    
    useEffect(() => {
        aiRef.current = new GoogleGenAI({ apiKey: process.env.API_KEY });
        return () => {
            if (intervalRef.current) clearInterval(intervalRef.current);
        };
    }, []);

    const generateMockIpDetails = (ip) => {
        const isps = ['Comcast Cable', 'AT&T U-verse', 'Verizon Fios', 'Spectrum', 'Starlink', 'Level 3 Communications'];
        const locations = ['Ashburn, VA', 'Dallas, TX', 'Los Angeles, CA', 'Frankfurt, DE', 'London, UK', 'Singapore'];
        const location = locations[Math.floor(Math.random() * locations.length)];
        const isp = isps[Math.floor(Math.random() * isps.length)];
        const whois = `
NetRange:       ${ip.split('.').slice(0, 2).join('.')}.0.0 - ${ip.split('.').slice(0, 2).join('.')}.255.255
CIDR:           ${ip.split('.').slice(0, 2).join('.')}.0.0/16
NetName:        DATA-CENTER-NET
OrgName:        ${isp}
OrgId:          DC-${Math.floor(Math.random() * 1000)}
Address:        123 Network Drive
City:           ${location.split(', ')[0]}
Country:        ${location.split(', ')[1] || 'US'}
RegDate:        2022-01-15
Updated:        2024-05-20
        `.trim();

        return { isp, location, whois };
    };

    const getCarrierDetails = async (identifier) => {
        if (!aiRef.current) return;
        setLog(prev => [`[${new Date().toLocaleTimeString()}] Querying Global Carrier Database for ${identifier.value}...`, ...prev]);
        try {
            const prompt = `You are a carrier database API. For the identifier "${identifier.value}", generate a plausible, fictional owner name (can be 'Anonymous' or 'Prepaid User'), a realistic mobile carrier name, and an account status (e.g., 'Active', 'Suspended'). Return ONLY a JSON object with keys: "owner", "carrier", "status". Example: {"owner": "John Smith", "carrier": "Verizon", "status": "Active"}`;
            const response = await aiRef.current.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
            });
            const text = response.text.replace(/```json|```/g, '').trim();
            const data = JSON.parse(text);
            const initialSignal = - (Math.floor(Math.random() * (95 - 75) + 75));
            setSignalDetails({
                ...data,
                signalStrength: initialSignal,
                towerId: `TWR-${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${Math.floor(100 + Math.random() * 900)}`
            });
            setAccuracyRadius(5);
        } catch (error) {
            console.error("AI carrier lookup failed:", error);
            setLog(prev => [`[${new Date().toLocaleTimeString()}] Carrier DB query failed. Proceeding with last known data.`, ...prev]);
            setSignalDetails({ owner: 'N/A', carrier: 'N/A', status: 'Unknown', signalStrength: -100, towerId: 'N/A' });
        }
    };

    const getNextAiLog = async (isSatellite) => {
        if (!aiRef.current) return { log: 'Connection lost.', pos: targetPos };
        try {
            const prompt = isSatellite
              ? `You are a satellite tracking system AI. The target's last known coordinates on a 100x100 grid were (${targetPos.x.toFixed(2)}, ${targetPos.y.toFixed(2)}). Generate the NEXT update as a JSON object. The object must contain: 1. A "pos" object with new "x" and "y" coordinates, representing a plausible small movement (within 2-4 units) in a consistent direction. 2. A "log" string with a brief, realistic, one-sentence contextual intelligence update based on the movement (e.g., "Movement consistent with travel on a main road.", "Target is stationary in a commercial district."). Return ONLY the JSON object. Example: {"pos": {"x": 52.1, "y": 51.5}, "log": "Subject appears to be moving at a walking pace."}`
              : `You are a cellular network tracking system. The previous signal strength was ${signalDetails?.signalStrength || -85}dBm. The target is moving through a mixed urban environment. Generate the NEXT brief, realistic, one-sentence status log entry. Include a new signal strength value (plausibly fluctuating around the previous value, between -60 and -110dBm), and a technical comment about the signal (e.g., tower handover, environmental interference, signal quality). Example: "Signal strength at -92dBm, handover to tower C-47B complete." or "Signal dropped to -105dBm, possible subway interference." Return ONLY the log sentence.`;

            const response = await aiRef.current.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
            });
            
            const text = response.text.replace(/```json|```/g, '').trim();
            
            if (isSatellite) {
                const data = JSON.parse(text);
                return { log: `[CONTEXT-AI] ${data.log}`, pos: data.pos };
            } else {
                 return { log: text, pos: null };
            }

        } catch (error) {
            console.error("AI log generation failed:", error);
             return { log: 'Standard triangulation. Re-establishing connection...', pos: null };
        }
    };

    useEffect(() => {
        if (intervalRef.current) clearInterval(intervalRef.current);

        if (activeIdentifier) {
            setLog(prev => [`[${new Date().toLocaleTimeString()}] Initiating track on ${activeIdentifier.type}: ${activeIdentifier.value}`, ...prev].slice(0, 10));

            const isImeiTrack = activeIdentifier.type === 'IMEI';
            const isMobileTrack = activeIdentifier.type === 'Mobile Number';
            const isSatelliteTrack = activeIdentifier.type === 'Satellite Uplink';
            const isIpTrack = activeIdentifier.type === 'IP Address';
            
            setSignalDetails(null);
            setIpDetails(null);
            setImeiDetails(null);
            setImeiSessionId(null);
            setCallSession(null);
            setNetworkPath([]);

            if (isImeiTrack) {
                // Connect to backend IMEI Tracking Engine
                fetch('/api/tracker/imei/initiate', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ imei: activeIdentifier.value }),
                })
                .then(res => res.json())
                .then(data => {
                    if (data.success && data.telemetry) {
                        const t = data.telemetry;
                        const dev = data.device;
                        setImeiSessionId(data.sessionId);
                        setImeiDetails({
                            ...dev,
                            servingTower: t.servingTower,
                            neighborTowers: t.neighborTowers,
                            signalQuality: t.signalQuality,
                            timingAdvance: t.timingAdvance,
                            estimatedDistanceMeters: t.estimatedDistanceMeters,
                        });
                        setSignalDetails({
                            owner: `${dev.brand} ${dev.model}`,
                            carrier: `${dev.radioTech} (${dev.eirStatus})`,
                            status: dev.eirStatus,
                            signalStrength: t.signalStrength,
                            towerId: t.servingTower.id,
                        });
                        setTargetPos(t.pos);
                        setAccuracyRadius(t.accuracyRadius);
                        setLocationHistory([t.pos]);
                        setLog(prev => [`[${t.timestamp}] ${t.log}`, ...prev].slice(0, 10));

                        // Continuous Telemetry Stream
                        intervalRef.current = window.setInterval(async () => {
                            try {
                                const telRes = await fetch(`/api/tracker/imei/${data.sessionId}/telemetry`);
                                const telData = await telRes.json();
                                if (telData.success && telData.telemetry) {
                                    const nextT = telData.telemetry;
                                    setTargetPos(nextT.pos);
                                    setLocationHistory(hist => [...hist, nextT.pos].slice(-50));
                                    setAccuracyRadius(nextT.accuracyRadius);
                                    setSignalDetails(prev => ({
                                        ...prev,
                                        signalStrength: nextT.signalStrength,
                                        towerId: nextT.servingTower.id,
                                    }));
                                    setImeiDetails(prev => ({
                                        ...prev,
                                        servingTower: nextT.servingTower,
                                        neighborTowers: nextT.neighborTowers,
                                        signalQuality: nextT.signalQuality,
                                        timingAdvance: nextT.timingAdvance,
                                        estimatedDistanceMeters: nextT.estimatedDistanceMeters,
                                    }));
                                    setLog(prev => [`[${nextT.timestamp}] ${nextT.log}`, ...prev].slice(0, 10));
                                }
                            } catch (e) {
                                console.error("IMEI telemetry polling error:", e);
                            }
                        }, 2600);
                    } else {
                        setLog(prev => [`[${new Date().toLocaleTimeString()}] Carrier EIR lookup failed: ${data.error || 'Unknown error'}`, ...prev]);
                    }
                })
                .catch(err => {
                    console.error("IMEI initiate error:", err);
                    setLog(prev => [`[${new Date().toLocaleTimeString()}] Carrier backend gateway unavailable.`, ...prev]);
                });
            } else if (isMobileTrack) {
                // Live Phone Call Tracking via SS7/SIP Telephony Gateway
                if (!isAudioMuted) playDialingSequence(activeIdentifier.value);
                fetch('/api/tracker/call/dial', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ phoneNumber: activeIdentifier.value }),
                })
                .then(res => res.json())
                .then(data => {
                    if (data.success && data.session) {
                        const s = data.session;
                        setCallSession(s);
                        prevCallStateRef.current = s.callState;
                        setSignalDetails({
                            owner: `${s.callerName} (${s.formattedNumber})`,
                            carrier: `${s.carrier} • ${s.callChannel}`,
                            status: s.callState,
                            signalStrength: s.signalStrength,
                            towerId: s.servingTower?.id || 'TWR-A12',
                        });
                        setTargetPos(s.pos);
                        setAccuracyRadius(s.accuracyRadius);
                        setLocationHistory([s.pos]);
                        setLog(prev => [...s.logHistory, ...prev].slice(0, 15));

                        // High-frequency telemetry & audio wave polling (1.2s)
                        intervalRef.current = window.setInterval(async () => {
                            try {
                                const telRes = await fetch(`/api/tracker/call/${s.sessionId}/telemetry`);
                                const telData = await telRes.json();
                                if (telData.success && telData.session) {
                                    const cur = telData.session;
                                    
                                    // Audio Cues on state transitions
                                    if (prevCallStateRef.current !== cur.callState) {
                                        if (cur.callState === 'RINGING' && !isAudioMuted) {
                                            playRingbackTone();
                                        } else if (cur.callState === 'CONNECTED' && !isAudioMuted) {
                                            playCallConnectedCue();
                                        }
                                        prevCallStateRef.current = cur.callState;
                                    }

                                    setCallSession(cur);
                                    setTargetPos(cur.pos);
                                    setLocationHistory(hist => [...hist, cur.pos].slice(-50));
                                    setAccuracyRadius(cur.accuracyRadius);
                                    setSignalDetails(prev => ({
                                        ...prev,
                                        status: cur.callState,
                                        signalStrength: cur.signalStrength,
                                        towerId: cur.servingTower?.id || 'TWR-A12',
                                    }));
                                    setLog(prev => {
                                        const newLogs = cur.logHistory || [];
                                        const combined = [...newLogs, ...prev];
                                        return Array.from(new Set(combined)).slice(0, 15);
                                    });
                                }
                            } catch (e) {
                                console.error("Call telemetry polling error:", e);
                            }
                        }, 1200);
                    } else {
                        setLog(prev => [`[${new Date().toLocaleTimeString()}] Telephony routing error: ${data.error || 'Failed to place call'}`, ...prev]);
                    }
                })
                .catch(err => {
                    console.error("Call dial error:", err);
                    setLog(prev => [`[${new Date().toLocaleTimeString()}] Telephony gateway unavailable.`, ...prev]);
                });
            } else if (isIpTrack) {
                setIpDetails(generateMockIpDetails(activeIdentifier.value));
            } else if (isSatelliteTrack) {
                getCarrierDetails(activeIdentifier);
            }

            if (!isImeiTrack && !isMobileTrack && (isIpTrack || isSatelliteTrack)) {
                intervalRef.current = window.setInterval(async () => {
                    let logUpdate;
                    
                    if (isIpTrack) {
                        const networkPaths = [
                            { name: 'Direct Connection', baseLatency: 20, latencyRange: 40, accuracy: 8, failChance: 0.05 },
                            { name: 'Cloudflare Proxy', baseLatency: 50, latencyRange: 50, accuracy: 10, failChance: 0.05 },
                            { name: 'VPN Tunnel', baseLatency: 80, latencyRange: 100, accuracy: 14, failChance: 0.15 },
                            { name: 'TOR Exit Node', baseLatency: 150, latencyRange: 150, accuracy: 18, failChance: 0.25 },
                        ];
                        
                        const pathConfig = networkPaths[Math.floor(Math.random() * networkPaths.length)];
                        setAccuracyRadius(pathConfig.accuracy);

                        let currentPath = [{ type: 'source', name: 'PRIMATECH HQ' }];
                        if (pathConfig.name === 'Direct Connection') {
                            currentPath.push({ type: 'hop', name: 'Level 3 ISP' });
                        } else if (pathConfig.name === 'Cloudflare Proxy') {
                            currentPath.push({ type: 'hop', name: 'Cogent ISP' });
                            currentPath.push({ type: 'proxy', name: 'Cloudflare' });
                        } else if (pathConfig.name === 'VPN Tunnel') {
                            currentPath.push({ type: 'hop', name: 'Local ISP' });
                            currentPath.push({ type: 'vpn', name: 'VPN Gateway' });
                        } else if (pathConfig.name === 'TOR Exit Node') {
                            currentPath.push({ type: 'tor', name: 'TOR Relay' });
                            currentPath.push({ type: 'tor', name: 'TOR Exit Node' });
                        }
                        currentPath.push({ type: 'target', name: activeIdentifier.value });
                        setNetworkPath(currentPath);
                        
                        const randomRoll = Math.random();
                        let newLog;
                        if (randomRoll < pathConfig.failChance) {
                            if (Math.random() > 0.5) {
                                newLog = `Ping timed out. `;
                            } else {
                                newLog = `Host unreachable. `;
                            }
                        } else {
                            const latency = pathConfig.baseLatency + Math.floor(Math.random() * pathConfig.latencyRange);
                            newLog = `Ping successful: ${latency}ms latency. `;
                        }
                    
                        newLog += `Routing via ${pathConfig.name}.`;
                        logUpdate = { log: newLog, pos: null };
                    } else { // Mobile or Satellite Track
                        logUpdate = await getNextAiLog(isSatelliteTrack);
                        
                        // Handle mobile-specific updates
                        if (isMobileTrack && !isSatelliteTrack) {
                            const strengthMatch = logUpdate.log.match(/-(\d+)/);
                            const towerMatch = logUpdate.log.match(/tower ([A-Z0-9-]+)/i);
                            
                            if (strengthMatch) {
                                const newStrength = -parseInt(strengthMatch[1], 10);
                                 setSignalDetails(prev => ({ ...prev, signalStrength: newStrength }));
                                 if (newStrength > -80) setAccuracyRadius(2);
                                 else if (newStrength < -100) setAccuracyRadius(10);
                                 else setAccuracyRadius(5);
                            }
                            if (towerMatch) {
                                 setSignalDetails(prev => ({ ...prev, towerId: towerMatch[1].toUpperCase() }));
                            }
                        }
                    }

                    setTargetPos(prev => {
                        let newPos;
                        if(logUpdate.pos) {
                           newPos = {
                             x: Math.max(10, Math.min(90, logUpdate.pos.x)),
                             y: Math.max(10, Math.min(90, logUpdate.pos.y)),
                           };
                        } else {
                           newPos = {
                                x: Math.max(10, Math.min(90, prev.x + (Math.random() - 0.5) * 4)),
                                y: Math.max(10, Math.min(90, prev.y + (Math.random() - 0.5) * 4)),
                           };
                        }
                        setLocationHistory(hist => [...hist, newPos].slice(-50));
                        return newPos;
                    });
                    
                    setLog(prev => [`[${new Date().toLocaleTimeString()}] ${logUpdate.log}`, ...prev].slice(0, 10));

                }, 2800);
            }
        } else if (!droneState) {
             setLog([`[${new Date().toLocaleTimeString()}] System idle. Awaiting tracking vector.`]);
             setAccuracyRadius(0);
             setLocationHistory([]);
             setIpDetails(null);
             setSignalDetails(null);
             setImeiDetails(null);
             setImeiSessionId(null);
             setNetworkPath([]);
        }

        return () => {
            if (intervalRef.current) clearInterval(intervalRef.current);
        };
    }, [activeIdentifier]);

    useEffect(() => {
        if (initialVector && initialVector.value) {
            if (intervalRef.current) clearInterval(intervalRef.current);
            setTrackingType(initialVector.type);
            setTrackingInput(initialVector.value);
            setLog([]);
            setLocationHistory([]);
            setTargetPos({ x: 50, y: 50 });
            setAccuracyRadius(0);
            setDroneState(null);
            setNetworkPath([]);
            setSignalDetails(null);
            setIpDetails(null);
            setImeiDetails(null);
            setImeiSessionId(null);
            setActiveIdentifier({ type: initialVector.type, value: initialVector.value });
        }
    }, [initialVector]);

    const handleStartTrack = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (!trackingInput && trackingType !== 'Drone Surveillance') {
            alert("Please provide an identifier to track.");
            return;
        }
        if (intervalRef.current) clearInterval(intervalRef.current);
        setLog([]);
        setLocationHistory([]);
        setTargetPos({ x: 50, y: 50 });
        setAccuracyRadius(0);
        setNetworkPath([]);
        setSignalDetails(null);
        setImeiDetails(null);
        setImeiSessionId(null);
        setDroneSession(null);

        if (trackingType === 'Drone Surveillance') {
            const launchCallsign = trackingInput && trackingInput.trim().length > 0 ? trackingInput.trim() : 'RAVEN-01';
            setActiveIdentifier({ type: 'Drone Surveillance', value: launchCallsign });
            setLog(prev => [`[${new Date().toLocaleTimeString()}] Requesting UAV launch authorization for ${launchCallsign}...`, ...prev]);
            
            fetch('/api/tracker/drone/launch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    callsign: launchCallsign,
                    targetPos: targetPos || { x: 50, y: 50 },
                }),
            })
            .then(res => res.json())
            .then(data => {
                if (data.success && data.session) {
                    const s = data.session;
                    setDroneSession(s);
                    setTargetPos(s.pos);
                    setLocationHistory([s.pos]);
                    setLog(prev => [...s.logHistory, ...prev].slice(0, 15));

                    // Start continuous UAV telemetry polling (1.2s)
                    intervalRef.current = window.setInterval(async () => {
                        try {
                            const telRes = await fetch(`/api/tracker/drone/${s.sessionId}/telemetry`);
                            const telData = await telRes.json();
                            if (telData.success && telData.session) {
                                const cur = telData.session;
                                setDroneSession(cur);
                                setTargetPos(cur.pos);
                                setLocationHistory(hist => [...hist, cur.pos].slice(-60));
                                if (cur.logHistory && cur.logHistory.length > 0) {
                                    setLog(prev => [`[${new Date().toLocaleTimeString()}] ${cur.logHistory[0]}`, ...prev].slice(0, 15));
                                }
                            }
                        } catch (e) {
                            console.error("Drone telemetry error:", e);
                        }
                    }, 1200);
                } else {
                    setLog(prev => [`[${new Date().toLocaleTimeString()}] UAV launch failed: ${data.error || 'Autopilot rejected launch'}`, ...prev]);
                }
            })
            .catch(err => {
                console.error("Failed to launch drone:", err);
                setLog(prev => [`[${new Date().toLocaleTimeString()}] UAV launch failure: Datalink server unreachable.`, ...prev]);
            });
        } else {
            setDroneSession(null);
            setActiveIdentifier({ type: trackingType, value: trackingInput });
        }
    };

    const handleStopTrack = () => {
        if (intervalRef.current) clearInterval(intervalRef.current);
        if (callSession?.sessionId) {
            fetch(`/api/tracker/call/${callSession.sessionId}/hangup`, { method: 'POST' }).catch(() => {});
            if (!isAudioMuted) playCallEndCue();
        }
        if (droneSession?.sessionId) {
            fetch(`/api/tracker/drone/${droneSession.sessionId}/recall`, { method: 'POST' }).catch(() => {});
        }
        setLocationHistory([]);
        setActiveIdentifier(null);
        setNetworkPath([]);
        setImeiDetails(null);
        setImeiSessionId(null);
        setCallSession(null);
        setDroneSession(null);
        setSignalDetails(null);
        setIpDetails(null);
        setAccuracyRadius(0);
        setLog(prev => [`[${new Date().toLocaleTimeString()}] Tracking session terminated.`, ...prev]);
    };
    
    const handleDroneControl = (action: string, value?: any) => {
        if (!droneSession?.sessionId) return;
        fetch(`/api/tracker/drone/${droneSession.sessionId}/control`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, value }),
        })
        .then(res => res.json())
        .then(data => {
            if (data.success && data.session) {
                setDroneSession(data.session);
            }
        })
        .catch(console.error);
    };

    const handlePushToIntelClick = () => {
        if(activeIdentifier) onPushToIntel(activeIdentifier);
    };

    const handleExportClick = () => {
        if(activeIdentifier) {
            let exportData;
            if (activeIdentifier.type === 'IMEI' && imeiDetails) {
                exportData = {
                    subjectName: `Target (${imeiDetails.brand} ${imeiDetails.model})`,
                    alias: `IMEI: ${activeIdentifier.value}`,
                    lastKnownLocation: `Near Base Station ${signalDetails?.towerId || 'Cell Tower'} (LAC: ${imeiDetails.servingTower?.lac || '4011'})`,
                    personalOrigins: `3GPP Cellular IMEI Triangulation Telemetry:\n- Hardware: ${imeiDetails.brand} ${imeiDetails.model}\n- TAC: ${imeiDetails.tac} (SN: ${imeiDetails.serialNumber})\n- Baseband Modem: ${imeiDetails.chipset}\n- Radio Standard: ${imeiDetails.radioTech}\n- EIR Database Status: ${imeiDetails.eirStatus}\n- Serving Cell: ${imeiDetails.servingTower?.id} (${imeiDetails.servingTower?.freqBand})\n- Timing Advance: TA ${imeiDetails.timingAdvance} (Estimated Range: ~${imeiDetails.estimatedDistanceMeters}m)\n- Signal Strength: ${signalDetails?.signalStrength} dBm (RSRQ: ${imeiDetails.signalQuality} dB)`
                };
            } else if (activeIdentifier.type === 'Mobile Number' && callSession) {
                exportData = {
                    subjectName: `${callSession.callerName} (${callSession.formattedNumber})`,
                    alias: `MSISDN: ${callSession.formattedNumber} | IMSI: ${callSession.imsi}`,
                    lastKnownLocation: `Near Base Station ${callSession.servingTower?.id || 'Cell Tower'} (Azimuth: ${callSession.servingTower?.azimuthDeg}°, LAC: ${callSession.servingTower?.lac})`,
                    personalOrigins: `Live Telephony Voice Intercept & Call Origin Triangulation:\n- Target MSISDN: ${callSession.formattedNumber}\n- Subject Identity: ${callSession.callerName}\n- Carrier: ${callSession.carrier} (${callSession.country})\n- IMSI: ${callSession.imsi}\n- Core Network Node: ${callSession.servingMscVlr} (HLR: ${callSession.hlrRoutingAddress})\n- Voice Channel: ${callSession.callChannel} [${callSession.codec}]\n- Origin Serving Cell: ${callSession.servingTower?.id} (Cell ID: ${callSession.servingTower?.cellId})\n- Sector Azimuth: ${callSession.servingTower?.azimuthDeg}°\n- Timing Advance: TA ${callSession.timingAdvance} (~${callSession.estimatedDistanceMeters}m range)\n- Signal Strength: ${callSession.signalStrength} dBm\n- Call Intercept Duration: ${callSession.durationSeconds}s\n- Last Decoded Speech: "${callSession.lastTranscript || 'Audio carrier stream active'}"`
                };
            } else if (activeIdentifier.type === 'Drone Surveillance' && droneSession) {
                exportData = {
                    subjectName: `UAV Recon Mission: ${droneSession.callsign} (${droneSession.model})`,
                    alias: `Tail: ${droneSession.tailNumber} | Mode: ${droneSession.flightMode}`,
                    lastKnownLocation: `Airspace ${droneSession.lat.toFixed(5)}°N, ${Math.abs(droneSession.lon).toFixed(5)}°W [Alt: ${droneSession.altitudeAglM}m AGL]`,
                    personalOrigins: `UAV Aerial Surveillance & Tactical Sensor Dossier:\n- Callsign / Platform: ${droneSession.callsign} (${droneSession.model})\n- Tail Identifier: ${droneSession.tailNumber}\n- Autopilot State: ${droneSession.flightMode} (Altitude: ${droneSession.altitudeAglM}m AGL / ${droneSession.altitudeMslM}m MSL)\n- Flight Dynamics: ${droneSession.speedKmh} km/h (${droneSession.speedKnots} knots) | Heading: ${droneSession.headingDeg.toFixed(0)}° (Pitch: ${droneSession.pitchDeg}°, Roll: ${droneSession.rollDeg}°)\n- Sensor Payload: ${droneSession.sensorMode} [Optical Zoom: ${droneSession.opticalZoom}x]\n- Gimbal Articulation: Pitch ${droneSession.gimbalPitchDeg}° | Yaw ${droneSession.gimbalYawDeg}°\n- Laser Rangefinder: ${droneSession.laserRangeM}m to ground intersection\n- Battery Telemetry: ${droneSession.batteryPercent}% (${droneSession.batteryVoltageV}V)\n- Datalink Signal: ${droneSession.linkRssiDbm} dBm (${droneSession.linkQualityPct}% Link Quality)\n- Detected Targets in Frame:\n${droneSession.detectedTargets?.map((t: any) => `  * [${t.id}] ${t.label} (Confidence: ${(t.confidence * 100).toFixed(0)}%) - Ground Fix: ${t.groundCoord?.lat.toFixed(5)}, ${t.groundCoord?.lon.toFixed(5)} | Behavior: ${t.behavior}`).join('\n') || '  * None in current frame'}\n- Flight Duration: ${Math.floor(droneSession.flightDurationSeconds / 60)}m ${droneSession.flightDurationSeconds % 60}s`
                };
            } else {
                exportData = {
                    alias: activeIdentifier.value,
                    lastKnownLocation: `Near Tower ${signalDetails?.towerId || baseStations[Math.floor(Math.random() * baseStations.length)].id}`,
                    personalOrigins: `Subject tracked via ${activeIdentifier.type}. Requires further intelligence gathering.`
                };
            }
            onExportToCaseFile(exportData);
        }
    };
    
    const handleExportIpDetailsClick = () => {
        if (!activeIdentifier || !ipDetails) return;

        const detailsString = `
IP Address Details:
-------------------
ISP: ${ipDetails.isp}
Approx. Location: ${ipDetails.location}

--- WHOIS RECORD ---
${ipDetails.whois}
        `.trim();

        const exportData = {
            subjectName: `Subject ${activeIdentifier.value}`,
            alias: activeIdentifier.value,
            personalOrigins: `Subject identified via IP tracking. Initial analysis appended below.\n\n${detailsString}`
        };
        onExportToCaseFile(exportData);
    };
    
    const isSatelliteTrackActive = activeIdentifier?.type === 'Satellite Uplink';

    const formatCallDuration = (sec: number) => {
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    };

    const renderControls = () => {
        if (droneSession) {
            return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span style={{ color: '#4ade80', fontWeight: 'bold', fontSize: '0.85rem' }}>
                                🛸 UAV AIRBORNE: {droneSession.callsign} [{droneSession.flightMode}]
                            </span>
                            <span style={{ color: 'var(--border-color)', fontSize: '0.75rem' }}>
                                ALT: {droneSession.altitudeAglM}m AGL • SPD: {droneSession.speedKmh} km/h • HDG: {droneSession.headingDeg.toFixed(0)}° • BAT: {droneSession.batteryPercent}%
                            </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <button type="button" onClick={handlePushToIntelClick} className="header-action-btn">Push to Intel</button>
                            <button type="button" onClick={handleExportClick} className="header-action-btn">Export Recon Dossier</button>
                            <button type="button" onClick={handleStopTrack} className="stop-track-btn">Recall UAV (RTL)</button>
                        </div>
                    </div>
                    
                    {/* Flight Deck Operational Sub-Bar */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap', fontSize: '0.75rem', background: 'rgba(2, 16, 39, 0.7)', padding: '6px 10px', borderRadius: '4px', border: '1px solid rgba(61, 138, 179, 0.3)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{ color: 'var(--primary-blue)', fontWeight: 'bold' }}>AUTOPILOT:</span>
                            {(['WAYPOINT_PATROL', 'ORBIT_TARGET', 'MANUAL_LOITER', 'RETURN_TO_LAUNCH'] as const).map(mode => (
                                <button
                                    key={mode}
                                    type="button"
                                    className={`drone-control-chip ${droneSession.flightMode === mode ? 'active' : ''}`}
                                    onClick={() => handleDroneControl('set_flight_mode', mode)}
                                >
                                    {mode === 'WAYPOINT_PATROL' ? 'Patrol Route' : mode === 'ORBIT_TARGET' ? 'Orbit Target' : mode === 'MANUAL_LOITER' ? 'Manual Loiter' : 'RTL'}
                                </button>
                            ))}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{ color: 'var(--primary-blue)', fontWeight: 'bold' }}>OPTICS:</span>
                            {(['EO_DAYLIGHT', 'IR_FLIR_WHITE', 'IR_FLIR_BLACK', 'NVG_GREEN'] as const).map(sensor => (
                                <button
                                    key={sensor}
                                    type="button"
                                    className={`drone-control-chip ${droneSession.sensorMode === sensor ? 'active' : ''}`}
                                    onClick={() => handleDroneControl('set_sensor_mode', sensor)}
                                >
                                    {sensor === 'EO_DAYLIGHT' ? 'EO Daylight' : sensor === 'IR_FLIR_WHITE' ? 'FLIR White' : sensor === 'IR_FLIR_BLACK' ? 'FLIR Black' : 'NVG Green'}
                                </button>
                            ))}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{ color: 'var(--primary-blue)', fontWeight: 'bold' }}>ZOOM:</span>
                            {[1, 2, 5, 10, 20, 30].map(z => (
                                <button
                                    key={z}
                                    type="button"
                                    className={`drone-control-chip ${droneSession.opticalZoom === z ? 'active' : ''}`}
                                    onClick={() => handleDroneControl('set_zoom', z)}
                                >
                                    {z}x
                                </button>
                            ))}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{ color: 'var(--primary-blue)', fontWeight: 'bold' }}>MANUAL TRIM:</span>
                            <button type="button" className="drone-control-chip" onClick={() => handleDroneControl('rotate_ccw')}>⟲ Yaw -15°</button>
                            <button type="button" className="drone-control-chip" onClick={() => handleDroneControl('rotate_cw')}>⟳ Yaw +15°</button>
                            <button type="button" className="drone-control-chip" onClick={() => handleDroneControl('ascend')}>▲ Alt +50m</button>
                            <button type="button" className="drone-control-chip" onClick={() => handleDroneControl('descend')}>▼ Alt -50m</button>
                        </div>
                    </div>
                </div>
            );
        }
        if (activeIdentifier) {
            const isCallActive = activeIdentifier.type === 'Mobile Number' && callSession;
            let label = isSatelliteTrackActive 
                ? `UPLINK ACTIVE: ${activeIdentifier.value}` 
                : `TRACKING: ${activeIdentifier.type} - ${activeIdentifier.value}`;

            if (isCallActive) {
                const state = callSession.callState;
                if (state === 'DIALING') {
                    label = `📞 DIALING: ${callSession.formattedNumber} [SS7 IAM SENT]`;
                } else if (state === 'RINGING') {
                    label = `🔔 RINGING: ${callSession.formattedNumber} [PAGING TARGET]`;
                } else if (state === 'CONNECTED') {
                    label = `🔴 LIVE CALL INTERCEPT: ${callSession.formattedNumber} [${formatCallDuration(callSession.durationSeconds)}]`;
                } else {
                    label = `CALL TERMINATED: ${callSession.formattedNumber}`;
                }
            }

            return (
                <div className="active-track-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <span className="active-track-label" style={{
                        color: isCallActive && callSession.callState === 'CONNECTED' ? '#4ade80' : 'var(--text-color)',
                        fontWeight: 'bold'
                    }}>
                        {label}
                    </span>
                    {isCallActive && (
                        <button 
                            type="button" 
                            className="header-action-btn"
                            onClick={() => setIsAudioMuted(!isAudioMuted)}
                            style={{ opacity: isAudioMuted ? 0.6 : 1 }}
                        >
                            {isAudioMuted ? '🔇 Audio Muted' : '🔊 Audio Active'}
                        </button>
                    )}
                    <button type="button" onClick={handleStopTrack} className="stop-track-btn">
                        {isCallActive ? 'Hang Up' : 'Stop'}
                    </button>
                    <button type="button" onClick={handlePushToIntelClick}>Push to Intel</button>
                    {activeIdentifier.type === 'IP Address' ? (
                        <button type="button" onClick={handleExportIpDetailsClick} disabled={!ipDetails}>Export IP Details</button>
                    ) : (
                        <button type="button" onClick={handleExportClick}>
                            {activeIdentifier.type === 'Mobile Number' ? 'Export Call Dossier' : 'Export Case File'}
                        </button>
                    )}
                </div>
            );
        }
        return (
            <div>
                <form onSubmit={handleStartTrack} className="tracker-form-grid">
                    <div className="form-group">
                        <label htmlFor="trackingType">Vector Type</label>
                        <select id="trackingType" value={trackingType} onChange={e => setTrackingType(e.target.value)}>
                            <option value="IMEI">IMEI (Cellular 3GPP)</option>
                            <option value="Mobile Number">Mobile Number (Live Call Intercept)</option>
                            <option value="IP Address">IP Address</option>
                            <option value="Drone Surveillance">Drone Surveillance</option>
                        </select>
                    </div>
                    <div className="form-group">
                        <label htmlFor="trackingInput">Identifier / Phone Number</label>
                        <input 
                            type="text" 
                            id="trackingInput" 
                            value={trackingInput} 
                            onChange={e => setTrackingInput(e.target.value)} 
                            placeholder={
                                trackingType === 'IMEI' 
                                    ? 'Enter 15-digit IMEI (e.g. 354892091234567)' 
                                    : trackingType === 'Mobile Number'
                                    ? 'Enter phone number (e.g. +1 202 555 0143)'
                                    : trackingType === 'Drone Surveillance' 
                                    ? 'Optional: Lat/Lon' 
                                    : 'Enter identifier...'
                            }
                        />
                    </div>
                    <button type="submit">
                        {trackingType === 'Mobile Number' ? 'Dial & Track' : 'Initiate'}
                    </button>
                </form>
                {trackingType === 'IMEI' && !activeIdentifier && (
                    <div style={{ marginTop: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.75rem' }}>
                        <span style={{ color: 'var(--border-color)', textTransform: 'uppercase' }}>Quick Fill IMEI:</span>
                        <button type="button" className="header-action-btn" onClick={() => setTrackingInput('354892098492015')}>iPhone 15 Pro</button>
                        <button type="button" className="header-action-btn" onClick={() => setTrackingInput('358249114820394')}>Galaxy S24 Ultra</button>
                        <button type="button" className="header-action-btn" onClick={() => setTrackingInput('356492083910248')}>Pixel 8 Pro</button>
                        <button type="button" className="header-action-btn" onClick={() => setTrackingInput('864920193481023')}>Iridium Tactical</button>
                    </div>
                )}
                {trackingType === 'Mobile Number' && !activeIdentifier && (
                    <div style={{ marginTop: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.75rem' }}>
                        <span style={{ color: 'var(--border-color)', textTransform: 'uppercase' }}>Quick Dial:</span>
                        <button type="button" className="header-action-btn" onClick={() => setTrackingInput('+1 202 555 0143')}>DC Executive (+1 202)</button>
                        <button type="button" className="header-action-btn" onClick={() => setTrackingInput('+1 415 555 2671')}>SF Operative (+1 415)</button>
                        <button type="button" className="header-action-btn" onClick={() => setTrackingInput('+1 212 555 0198')}>NY Target (+1 212)</button>
                        <button type="button" className="header-action-btn" onClick={() => setTrackingInput('+44 20 7946 0912')}>London Asset (+44 20)</button>
                    </div>
                )}
            </div>
        );
    };

    const coordsData = activeIdentifier ? computeRealCoordinates(targetPos.x, targetPos.y) : null;

    return (
        <section className="panel global-tracker-panel" aria-labelledby="global-tracker-title">
            <div id="global-tracker-title" className="panel-header">Global Tracking & Coordination</div>
            <div className="global-tracker-controls">
                {renderControls()}
            </div>

            <div className="tracking-container-wrapper">
                <div className="tracking-container">
                    <div className={`map-container ${isSatelliteTrackActive ? 'satellite-view' : ''}`}>
                        {coordsData && (
                            <div 
                                className="map-coords-badge"
                                onClick={() => setShowTargetCoords(prev => !prev)}
                                style={{
                                    position: 'absolute',
                                    top: '8px',
                                    right: '8px',
                                    background: 'rgba(1, 10, 27, 0.9)',
                                    border: '1px solid var(--primary-blue)',
                                    padding: '4px 8px',
                                    fontSize: '0.75rem',
                                    fontFamily: 'var(--body-font)',
                                    color: 'var(--text-color)',
                                    zIndex: 15,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    boxShadow: '0 0 10px rgba(109, 207, 246, 0.25)',
                                    borderRadius: '2px'
                                }}
                                title="Click to toggle live telemetry HUD"
                            >
                                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: showTargetCoords ? '#4ade80' : '#6dcff6', display: 'inline-block', animation: 'pulse 1.5s infinite' }} />
                                <span><strong>LIVE FIX:</strong> {coordsData.decimal}</span>
                                <span style={{ color: 'var(--border-color)', fontSize: '0.7rem' }}>[GRID: {coordsData.gridX}, {coordsData.gridY}]</span>
                            </div>
                        )}

                        {coordsData && showTargetCoords && (
                            <div 
                                className="target-coords-hud"
                                style={{
                                    left: `${Math.min(65, Math.max(3, targetPos.x + (targetPos.x > 60 ? -32 : 3)))}%`,
                                    top: `${Math.min(60, Math.max(3, targetPos.y + (targetPos.y > 60 ? -28 : 4)))}%`,
                                }}
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(109, 207, 246, 0.4)', paddingBottom: '4px', marginBottom: '6px' }}>
                                    <div style={{ color: 'var(--primary-blue)', fontWeight: 'bold', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#4ade80', display: 'inline-block', animation: 'pulse 1s infinite' }}></span>
                                        TARGET REAL-TIME TELEMETRY
                                    </div>
                                    <button 
                                        type="button"
                                        onClick={() => setShowTargetCoords(false)}
                                        style={{
                                            background: 'none',
                                            border: 'none',
                                            color: 'var(--border-color)',
                                            cursor: 'pointer',
                                            fontSize: '1.1rem',
                                            lineHeight: '1',
                                            padding: '0 2px'
                                        }}
                                    >
                                        ×
                                    </button>
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', color: 'var(--text-color)' }}>
                                    <div><strong style={{ color: 'var(--border-color)' }}>WGS84 GPS:</strong> <span style={{ color: '#4ade80', fontWeight: 'bold' }}>{coordsData.decimal}</span></div>
                                    <div><strong style={{ color: 'var(--border-color)' }}>DMS:</strong> <span>{coordsData.dms}</span></div>
                                    <div><strong style={{ color: 'var(--border-color)' }}>GRID COORD:</strong> <span>X: {coordsData.gridX}% | Y: {coordsData.gridY}%</span></div>
                                    <div><strong style={{ color: 'var(--border-color)' }}>MGRS:</strong> <span>{coordsData.mgrs}</span></div>
                                    <div><strong style={{ color: 'var(--border-color)' }}>ELEVATION:</strong> <span>{coordsData.elevationMeters}m ASL</span></div>
                                    <div><strong style={{ color: 'var(--border-color)' }}>ACCURACY:</strong> <span>±{accuracyRadius.toFixed(1)}m</span></div>
                                    {callSession && <div><strong style={{ color: 'var(--border-color)' }}>CELL TOWER:</strong> <span>{callSession.servingTower?.id || 'TWR-A12'}</span></div>}
                                    {imeiDetails && <div><strong style={{ color: 'var(--border-color)' }}>3GPP RANGE:</strong> <span>~{imeiDetails.estimatedDistanceMeters}m (TA {imeiDetails.timingAdvance})</span></div>}
                                </div>
                            </div>
                        )}

                        {activeIdentifier?.type === 'IP Address' ? (
                            <NetworkPathVisualizer path={networkPath} />
                        ) : (
                             <svg className="map-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
                                <defs>
                                    <clipPath id="droneViewClip">
                                        <circle cx="25" cy="75" r="20" />
                                    </clipPath>
                                    <pattern id="scanlines" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                                        <path d="M -1 2 L 2 -1 M 0 4 L 4 0 M 3 5 L 5 3" style={{stroke: 'var(--primary-bg)', strokeWidth: '0.5'}}/>
                                    </pattern>
                                </defs>
                                {Array.from({ length: 9 }).map((_, i) => (
                                    <g key={i}>
                                        <line x1={(i + 1) * 10} y1="0" x2={(i + 1) * 10} y2="100" className="map-grid" />
                                        <line x1="0" y1={(i + 1) * 10} x2="100" y2={(i + 1) * 10} className="map-grid" />
                                    </g>
                                ))}
                                {isSatelliteTrackActive && <rect x="0" y="0" width="100" height="100" className="satellite-overlay-rect" />}

                                {baseStations.map(s => (
                                     <g key={s.id}>
                                        <circle cx={s.x} cy={s.y} r="2" className={s.id.startsWith('SAT') ? 'satellite-marker' : 'station-marker'} />
                                        <text x={s.x + 2.5} y={s.y + 1} className="station-label">{s.id}</text>
                                        {activeIdentifier && ['Mobile Number', 'IMEI'].includes(activeIdentifier.type) && <line x1={s.x} y1={s.y} x2={targetPos.x} y2={targetPos.y} className="triangulation-line" />}
                                     </g>
                                ))}
                                {activeIdentifier && (
                                    <>
                                        {locationHistory.length > 1 && (
                                            <polyline 
                                                className="tracking-trail"
                                                points={locationHistory.map(p => `${p.x},${p.y}`).join(' ')}
                                            />
                                        )}
                                        <g className="uncertainty-area" style={{ transform: `translate(${targetPos.x}px, ${targetPos.y}px)` }}>
                                            <circle cx="0" cy="0" r={accuracyRadius} />
                                        </g>
                                        <g 
                                            className={`target-marker ${isSatelliteTrackActive ? 'satellite-lock' : ''} ${showTargetCoords ? 'target-locked' : ''}`} 
                                            style={{ transform: `translate(${targetPos.x}px, ${targetPos.y}px)` }}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setShowTargetCoords(prev => !prev);
                                            }}
                                            role="button"
                                            tabIndex={0}
                                            aria-label="Click to inspect live coordinates"
                                        >
                                            {showTargetCoords && (
                                                <g className="target-reticle-ring">
                                                    <circle cx="0" cy="0" r="4.5" fill="none" stroke="#6dcff6" strokeWidth="0.3" strokeDasharray="1.5 1" />
                                                    <line x1="-5.5" y1="0" x2="-2.5" y2="0" stroke="#6dcff6" strokeWidth="0.4" />
                                                    <line x1="2.5" y1="0" x2="5.5" y2="0" stroke="#6dcff6" strokeWidth="0.4" />
                                                    <line x1="0" y1="-5.5" x2="0" y2="-2.5" stroke="#6dcff6" strokeWidth="0.4" />
                                                    <line x1="0" y1="2.5" x2="0" y2="5.5" stroke="#6dcff6" strokeWidth="0.4" />
                                                </g>
                                            )}
                                            <circle cx="0" cy="0" r="1.5" />
                                            <circle cx="0" cy="0" r="1.5" className="pulse" />
                                        </g>
                                    </>
                                )}
                                {droneSession && (
                                    <>
                                        {/* Waypoint Route Layer */}
                                        {droneSession.flightMode === 'WAYPOINT_PATROL' && droneSession.patrolWaypoints && (
                                            <g className="drone-waypoints-layer">
                                                <polyline
                                                    points={droneSession.patrolWaypoints.map((w: any) => `${w.x},${w.y}`).concat(`${droneSession.patrolWaypoints[0].x},${droneSession.patrolWaypoints[0].y}`).join(' ')}
                                                    fill="none"
                                                    stroke="rgba(109, 207, 246, 0.4)"
                                                    strokeWidth="0.3"
                                                    strokeDasharray="1.5 1.5"
                                                />
                                                {droneSession.patrolWaypoints.map((w: any, idx: number) => (
                                                    <g key={w.name} style={{ transform: `translate(${w.x}px, ${w.y}px)` }}>
                                                        <circle cx="0" cy="0" r="1.2" fill={droneSession.currentWaypointIndex === idx ? '#4ade80' : 'rgba(109, 207, 246, 0.5)'} />
                                                        <text x="2" y="1" fontSize="2" fill="var(--border-color)">{w.name}</text>
                                                    </g>
                                                ))}
                                            </g>
                                        )}

                                        {/* Optical/Thermal Camera Ground Footprint Swath */}
                                        {(() => {
                                            const rad = (droneSession.headingDeg - 90) * Math.PI / 180;
                                            const fovAngle = (40 / Math.max(1, (droneSession.opticalZoom || 1) * 0.4)) * Math.PI / 180;
                                            const range = Math.max(8, (droneSession.altitudeAglM / 18) / Math.max(1, (droneSession.opticalZoom || 1) * 0.25));
                                            const p1x = droneSession.pos.x + Math.cos(rad - fovAngle / 2) * range;
                                            const p1y = droneSession.pos.y + Math.sin(rad - fovAngle / 2) * range;
                                            const p2x = droneSession.pos.x + Math.cos(rad + fovAngle / 2) * range;
                                            const p2y = droneSession.pos.y + Math.sin(rad + fovAngle / 2) * range;
                                            const isIr = droneSession.sensorMode?.includes('IR');
                                            return (
                                                <polygon
                                                    points={`${droneSession.pos.x},${droneSession.pos.y} ${p1x},${p1y} ${p2x},${p2y}`}
                                                    fill={isIr ? 'rgba(255, 77, 77, 0.15)' : 'rgba(109, 207, 246, 0.15)'}
                                                    stroke={isIr ? 'rgba(255, 77, 77, 0.6)' : 'rgba(109, 207, 246, 0.6)'}
                                                    strokeWidth="0.3"
                                                    strokeDasharray="1 1"
                                                />
                                            );
                                        })()}

                                        {/* Detected Ground Targets on Map */}
                                        {droneSession.detectedTargets?.map((tgt: any) => (
                                            <g key={tgt.id} style={{ transform: `translate(${tgt.groundCoord.x}px, ${tgt.groundCoord.y}px)` }}>
                                                <rect x="-1.5" y="-1.5" width="3" height="3" fill="none" stroke={droneSession.sensorMode?.includes('IR') ? '#ff4d4d' : '#facc15'} strokeWidth="0.3" strokeDasharray="0.8 0.8" />
                                                <text x="2.5" y="1" fontSize="1.8" fill={droneSession.sensorMode?.includes('IR') ? '#ff4d4d' : '#facc15'}>{tgt.id}</text>
                                            </g>
                                        ))}

                                        {/* UAV Aircraft Marker */}
                                        <g 
                                            className="drone-aircraft-marker" 
                                            style={{ 
                                                transform: `translate(${droneSession.pos.x}px, ${droneSession.pos.y}px) rotate(${droneSession.headingDeg}deg)`,
                                                transformOrigin: '0 0'
                                            }}
                                        >
                                            <path d="M 0 -4 L 3 2.5 L 0 1 L -3 2.5 Z" fill="var(--primary-blue)" stroke="#fff" strokeWidth="0.4" />
                                            <circle cx="0" cy="0" r="0.8" fill="#4ade80" />
                                            <line x1="0" y1="-4" x2="0" y2="-7" stroke="#4ade80" strokeWidth="0.4" strokeDasharray="0.8 0.8" />
                                        </g>
                                    </>
                                )}
                            </svg>
                        )}
                    </div>
                    <div className="tracking-details-column">
                        {droneSession && (
                            <div className="details-panel drone-deck-panel">
                                <div className="log-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span>TACTICAL EO/IR PAYLOAD • {droneSession.callsign}</span>
                                    <span style={{ color: '#4ade80', fontSize: '0.75rem', fontWeight: 'bold' }}>
                                        {droneSession.sensorMode} [{droneSession.opticalZoom}X]
                                    </span>
                                </div>
                                <div className="details-content" style={{ padding: '0.6rem' }}>
                                    {/* Simulated Real-Time Camera Viewport */}
                                    <div className={`drone-feed-viewport ${
                                        droneSession.sensorMode === 'IR_FLIR_WHITE' ? 'sensor-flir-white' :
                                        droneSession.sensorMode === 'IR_FLIR_BLACK' ? 'sensor-flir-black' :
                                        droneSession.sensorMode === 'NVG_GREEN' ? 'sensor-nvg' : 'sensor-eo'
                                    }`}>
                                        <div className="drone-feed-crosshair" />
                                        <div className="drone-feed-osd">
                                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                <span>{droneSession.callsign} [UAV-RECON]</span>
                                                <span>LRF: {droneSession.laserRangeM}m</span>
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.65rem' }}>
                                                <span>LAT: {droneSession.lat.toFixed(4)}°N  LON: {Math.abs(droneSession.lon).toFixed(4)}°W</span>
                                                <span>GIMBAL: {droneSession.gimbalPitchDeg}° / {droneSession.gimbalYawDeg}°</span>
                                            </div>
                                        </div>

                                        {/* AI Computer Vision Bounding Boxes in Video Feed */}
                                        {droneSession.detectedTargets?.map((tgt: any, idx: number) => (
                                            <div 
                                                key={tgt.id} 
                                                className="drone-target-box"
                                                style={{
                                                    top: `${30 + idx * 32}%`,
                                                    left: `${25 + (idx % 2) * 35}%`,
                                                    width: '38%',
                                                }}
                                            >
                                                {tgt.label} [{(tgt.confidence * 100).toFixed(0)}%]
                                            </div>
                                        ))}
                                    </div>

                                    {/* Telemetry Matrix Grid */}
                                    <div style={{
                                        display: 'grid',
                                        gridTemplateColumns: '1fr 1fr',
                                        gap: '0.4rem',
                                        fontSize: '0.75rem',
                                        marginTop: '0.6rem',
                                        background: 'rgba(0, 15, 30, 0.7)',
                                        padding: '6px 8px',
                                        borderRadius: '3px',
                                        border: '1px solid rgba(61, 138, 179, 0.2)'
                                    }}>
                                        <div><strong style={{ color: 'var(--primary-blue)' }}>ALTITUDE:</strong> {droneSession.altitudeAglM}m AGL ({droneSession.altitudeMslM}m MSL)</div>
                                        <div><strong style={{ color: 'var(--primary-blue)' }}>AIRSPEED:</strong> {droneSession.speedKmh} km/h ({droneSession.speedKnots} kts)</div>
                                        <div><strong style={{ color: 'var(--primary-blue)' }}>HEADING:</strong> {droneSession.headingDeg.toFixed(0)}° (P: {droneSession.pitchDeg}°, R: {droneSession.rollDeg}°)</div>
                                        <div><strong style={{ color: 'var(--primary-blue)' }}>BATTERY:</strong> <span style={{ color: droneSession.batteryPercent < 30 ? '#f87171' : '#4ade80' }}>{droneSession.batteryPercent}% ({droneSession.batteryVoltageV}V)</span></div>
                                        <div><strong style={{ color: 'var(--primary-blue)' }}>DATALINK:</strong> {droneSession.linkRssiDbm} dBm ({droneSession.linkQualityPct}%)</div>
                                        <div><strong style={{ color: 'var(--primary-blue)' }}>AUTOPILOT:</strong> {droneSession.flightMode}</div>
                                    </div>

                                    {/* Detected Targets Breakdown */}
                                    {droneSession.detectedTargets && droneSession.detectedTargets.length > 0 && (
                                        <div style={{ marginTop: '0.6rem' }}>
                                            <div style={{ fontSize: '0.7rem', color: 'var(--border-color)', fontWeight: 'bold', textTransform: 'uppercase', marginBottom: '0.3rem' }}>
                                                AI Optical Detections in Sector ({droneSession.detectedTargets.length}):
                                            </div>
                                            {droneSession.detectedTargets.map((tgt: any) => (
                                                <div key={tgt.id} style={{
                                                    background: 'rgba(2, 16, 39, 0.9)',
                                                    padding: '4px 6px',
                                                    marginBottom: '4px',
                                                    borderLeft: `3px solid ${droneSession.sensorMode.includes('IR') ? '#ff4d4d' : '#facc15'}`,
                                                    fontSize: '0.75rem'
                                                }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
                                                        <span>{tgt.id}: {tgt.label}</span>
                                                        <span style={{ color: '#4ade80' }}>{(tgt.confidence * 100).toFixed(0)}% Match</span>
                                                    </div>
                                                    <div style={{ color: 'var(--text-color)', fontSize: '0.7rem', opacity: 0.85 }}>
                                                        Fix: {tgt.groundCoord.lat.toFixed(5)}°N, {Math.abs(tgt.groundCoord.lon).toFixed(5)}°W • {tgt.behavior}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                        {callSession && (
                            <div className="details-panel">
                                <div className="log-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span>LIVE CALL INTERCEPT & ORIGIN</span>
                                    <span style={{ 
                                        color: callSession.callState === 'CONNECTED' ? '#4ade80' : '#facc15',
                                        fontSize: '0.75rem',
                                        fontWeight: 'bold'
                                    }}>
                                        {callSession.callState} • {formatCallDuration(callSession.durationSeconds)}
                                    </span>
                                </div>
                                <div className="details-content">
                                    {/* Real-time Audio Waveform Equalizer */}
                                    <div style={{
                                        display: 'flex',
                                        alignItems: 'flex-end',
                                        gap: '3px',
                                        height: '32px',
                                        background: 'rgba(0, 15, 30, 0.6)',
                                        padding: '4px 6px',
                                        borderRadius: '4px',
                                        border: '1px solid rgba(109, 207, 246, 0.3)',
                                        marginBottom: '0.6rem'
                                    }}>
                                        <span style={{ fontSize: '0.65rem', color: 'var(--border-color)', marginRight: '4px', alignSelf: 'center' }}>AUDIO RX:</span>
                                        {(callSession.audioLevels || [10, 20, 35, 25, 45, 60, 30, 20, 15, 5]).map((lvl: number, idx: number) => (
                                            <div 
                                                key={idx} 
                                                style={{
                                                    flex: 1,
                                                    height: `${callSession.callState === 'CONNECTED' ? Math.max(10, lvl) : 6}%`,
                                                    backgroundColor: lvl > 70 ? '#f87171' : lvl > 40 ? '#4ade80' : '#6dcff6',
                                                    borderRadius: '2px',
                                                    transition: 'height 0.15s ease'
                                                }}
                                            />
                                        ))}
                                    </div>
                                    <p><strong>Target:</strong> {callSession.callerName} ({callSession.formattedNumber})</p>
                                    <p><strong>Carrier:</strong> {callSession.carrier} ({callSession.country})</p>
                                    <p><strong>IMSI:</strong> {callSession.imsi}</p>
                                    <p><strong>Core MSC/VLR:</strong> {callSession.servingMscVlr}</p>
                                    <p><strong>Voice Bearer:</strong> {callSession.callChannel} • {callSession.codec}</p>
                                    <p><strong>Origin Serving Cell:</strong> {callSession.servingTower?.id} (Cell ID: {callSession.servingTower?.cellId}, LAC: {callSession.servingTower?.lac})</p>
                                    <p><strong>Sector Azimuth:</strong> {callSession.servingTower?.azimuthDeg}° (Freq: {callSession.servingTower?.freqBand})</p>
                                    <p><strong>Timing Advance:</strong> TA {callSession.timingAdvance} (~{callSession.estimatedDistanceMeters}m range)</p>
                                    <p><strong>Signal Power:</strong> {callSession.signalStrength} dBm</p>
                                    {callSession.lastTranscript && (
                                        <div style={{
                                            background: 'rgba(1, 10, 27, 0.8)',
                                            padding: '0.4rem 0.6rem',
                                            borderLeft: '3px solid #6dcff6',
                                            fontSize: '0.75rem',
                                            marginTop: '0.5rem',
                                            fontStyle: 'italic',
                                            color: '#e0f7ff'
                                        }}>
                                            <div style={{ fontSize: '0.65rem', color: 'var(--border-color)', fontWeight: 'bold', fontStyle: 'normal', textTransform: 'uppercase' }}>Decoded Audio Intercept:</div>
                                            "{callSession.lastTranscript}"
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                        {imeiDetails && (
                            <div className="details-panel">
                                <div className="log-header">3GPP HARDWARE & EIR</div>
                                <div className="details-content">
                                    <p><strong>Device:</strong> {imeiDetails.brand} {imeiDetails.model}</p>
                                    <p><strong>TAC / SN:</strong> {imeiDetails.tac} | {imeiDetails.serialNumber}</p>
                                    <p>
                                        <strong>EIR Status:</strong>{' '}
                                        <span style={{
                                            color: imeiDetails.eirStatus === 'WHITELISTED' ? '#4ade80' : imeiDetails.eirStatus === 'BLACKLISTED' ? '#f87171' : '#facc15',
                                            fontWeight: 'bold'
                                        }}>
                                            {imeiDetails.eirStatus}
                                        </span>
                                    </p>
                                    <p><strong>Radio / Modem:</strong> {imeiDetails.radioTech} • {imeiDetails.chipset}</p>
                                    <p><strong>Serving Cell:</strong> {imeiDetails.servingTower?.id} ({imeiDetails.servingTower?.freqBand})</p>
                                    <p><strong>Cell ID / LAC:</strong> {imeiDetails.servingTower?.cellId} / LAC {imeiDetails.servingTower?.lac}</p>
                                    <p><strong>Timing Advance:</strong> TA {imeiDetails.timingAdvance} (~{imeiDetails.estimatedDistanceMeters}m range)</p>
                                    <p><strong>RSRQ Quality:</strong> {imeiDetails.signalQuality} dB</p>
                                    <p><strong>Bands:</strong> {imeiDetails.bands?.slice(0, 4).join(', ')}</p>
                                </div>
                            </div>
                        )}
                        {ipDetails && (
                            <div className="details-panel">
                                <div className="log-header">IP ANALYSIS</div>
                                <div className="details-content">
                                    <p><strong>ISP:</strong> {ipDetails.isp}</p>
                                    <p><strong>Location:</strong> {ipDetails.location}</p>
                                    <h4>Whois Record:</h4>
                                    <pre>{ipDetails.whois}</pre>
                                </div>
                            </div>
                        )}
                        {signalDetails && !imeiDetails && (
                           <div className="details-panel">
                                <div className="log-header">SIGNAL ANALYSIS</div>
                                <div className="details-content">
                                    <p><strong>Owner:</strong> {signalDetails.owner}</p>
                                    <p><strong>Carrier:</strong> {signalDetails.carrier}</p>
                                    <p><strong>Status:</strong> {signalDetails.status}</p>
                                    { isSatelliteTrackActive ? 
                                       <p><strong>Uplink:</strong> ORION-7 (Active)</p>
                                      : <p><strong>Tower ID:</strong> {signalDetails.towerId}</p>
                                    }
                                    { !isSatelliteTrackActive && <p><strong>Strength:</strong> {signalDetails.signalStrength} dBm</p> }
                                </div>
                            </div>
                        )}
                        <div className="tracking-log">
                            <div className="log-header">{isSatelliteTrackActive ? 'SAT-INTEL FEED' : activeIdentifier?.type === 'IMEI' ? 'CELLULAR TELEMETRY FEED' : 'RMP STATUS LOG'}</div>
                            <div className="log-entries">
                                {log.map((entry, i) => <p key={i}>{entry}</p>)}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
};

const MapView = ({ caseFiles, onSelectCase, highlightedCaseId, onHighlightCase, zoomToCoords }) => {
    const [activeCase, setActiveCase] = useState(null);

    const handleMarkerClick = (file, e) => {
        e.stopPropagation();
        setActiveCase(file);
        onHighlightCase(file.caseId);
    };

    const handleMapClick = () => {
        setActiveCase(null);
        onHighlightCase(null);
    };

    return (
        <section className="panel map-view-panel" aria-labelledby="map-view-title">
            <div id="map-view-title" className="panel-header">Subject Location Map</div>
            <div className="map-container-wrapper" onClick={handleMapClick}>
                 <svg className="map-background-svg" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">
                    {Array.from({ length: 19 }).map((_, i) => (
                        <g key={`grid-${i}`}>
                            <line x1={(i + 1) * 5} y1="0" x2={(i + 1) * 5} y2="100" className="map-grid" />
                            <line x1="0" y1={(i + 1) * 5} x2="100" y2={(i + 1) * 5} className="map-grid" />
                        </g>
                    ))}
                    {zoomToCoords && (
                        <g className="zoom-reticle" style={{ transform: `translate(${zoomToCoords.x}px, ${zoomToCoords.y}px)` }}>
                            <circle cx="0" cy="0" r="1" />
                        </g>
                    )}
                </svg>

                {caseFiles.map(file => {
                    const coords = generateCoords(file.lastKnownLocation);
                    if (!coords) return null;
                    const isHighlighted = file.caseId === highlightedCaseId;

                    return (
                        <button 
                            key={file.caseId} 
                            className={`subject-marker ${isHighlighted ? 'highlighted' : ''}`}
                            style={{ left: `${coords.x}%`, top: `${coords.y}%` }}
                            onClick={(e) => handleMarkerClick(file, e)}
                            aria-label={`View details for ${file.subjectName}`}
                        >
                            <div className="pulse-ring"></div>
                        </button>
                    );
                })}

                {activeCase && highlightedCaseId === activeCase.caseId && (
                    <div 
                        className="map-infocard"
                        style={{ left: `${generateCoords(activeCase.lastKnownLocation)?.x}%`, top: `${generateCoords(activeCase.lastKnownLocation)?.y}%` }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="infocard-photo">
                            {activeCase.subjectPhoto ? (
                                <img src={activeCase.subjectPhoto} alt={activeCase.subjectName} />
                            ) : (
                                <div className="infocard-no-image">NO IMG</div>
                            )}
                        </div>
                        <div className="infocard-details">
                            <div className="infocard-name">{activeCase.subjectName}</div>
                            <div className="infocard-id">{activeCase.caseId}</div>
                            {activeCase.lastKnownLocation && (
                                <div className="infocard-location">
                                    {activeCase.lastKnownLocation}
                                    {getLocationTime(activeCase.lastKnownLocation) && 
                                        <span className="infocard-time">{getLocationTime(activeCase.lastKnownLocation)}</span>
                                    }
                                </div>
                            )}
                            {generateCoords(activeCase.lastKnownLocation) && (
                                <div style={{ fontSize: '0.75rem', color: '#4ade80', marginTop: '2px', fontFamily: 'var(--body-font)' }}>
                                    <strong>COORDS:</strong> {(38.8951 + (50 - generateCoords(activeCase.lastKnownLocation)!.y) * 0.0008).toFixed(4)}°N, {(77.0364 - (generateCoords(activeCase.lastKnownLocation)!.x - 50) * 0.001).toFixed(4)}°W [GRID: {generateCoords(activeCase.lastKnownLocation)!.x.toFixed(1)}, {generateCoords(activeCase.lastKnownLocation)!.y.toFixed(1)}]
                                </div>
                            )}
                            <button className="infocard-button" onClick={() => onSelectCase(activeCase)}>
                                View Case File
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
};

const CaseFilesList = ({ caseFiles, onSelectCase, onSort, sortConfig, highlightedCaseId, onShowOnMap, onHighlightCase }) => {
    const getSortClassName = (key) => {
        if (sortConfig.key !== key) return 'sortable';
        return `sortable sorted-${sortConfig.direction}`;
    };

    return (
        <section className="panel" aria-labelledby="cases-title">
            <div id="cases-title" className="panel-header">Active Case Files</div>
            <div className="case-list-table">
                <div className="case-list-header">
                    <div>Photo</div>
                    <div className={getSortClassName('caseId')} onClick={() => onSort('caseId')}>
                        Case ID
                    </div>
                    <div className={getSortClassName('subjectName')} onClick={() => onSort('subjectName')}>
                        Subject / Origins
                    </div>
                    <div className={getSortClassName('createdAt')} onClick={() => onSort('createdAt')}>
                        Date Created
                    </div>
                    <div>Actions</div>
                </div>
                <div className="case-list-container">
                    {caseFiles.length > 0 ? (
                        <ul className="case-list">
                            {caseFiles.map(file => (
                                <li 
                                  key={file.caseId} 
                                  className={`case-list-item ${file.caseId === highlightedCaseId ? 'highlighted' : ''}`}
                                  onClick={() => onHighlightCase(file.caseId)} 
                                  tabIndex={0}
                                >
                                    <div className="case-item-photo">
                                        {file.subjectPhoto ? <img src={file.subjectPhoto} alt={file.subjectName} /> : 'N/A'}
                                    </div>
                                    <div className="case-item-id">{file.caseId}</div>
                                    <div className="case-item-name-details">
                                        <div 
                                          className="case-item-name"
                                          onClick={(e) => {
                                              e.stopPropagation();
                                              onSelectCase(file);
                                          }}
                                        >
                                          {file.subjectName} {file.alias && `(${file.alias})`}
                                        </div>
                                        <div className="case-item-origins">{file.personalOrigins}</div>
                                    </div>
                                    <div className="case-item-date">
                                        {new Date(file.createdAt).toLocaleDateString()}
                                    </div>
                                    <div className="case-item-actions">
                                        <button 
                                            className="map-icon-btn" 
                                            title="Show on Map"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onShowOnMap(file);
                                            }}
                                        >
                                          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                                            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                                          </svg>
                                        </button>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <div className="no-cases-message">NO ACTIVE CASES</div>
                    )}
                </div>
            </div>
        </section>
    );
};

const CaseDetail = ({ caseFile, onClose }) => {
    const { 
        subjectName, alias, subjectPhoto, occupation, lastKnownLocation, 
        personalOrigins, caseId, status,
        biometrics
    } = caseFile;
    
    const locationTime = getLocationTime(lastKnownLocation);

    return (
        <section className="panel" aria-labelledby="case-detail-title">
            <div id="case-detail-title" className="panel-header">
                <span>Case File: {caseId}</span>
                <button onClick={onClose} className="header-action-btn">Close View</button>
            </div>
            <div className="detail-view-container">
                <div className="detail-left-column">
                    <div className="detail-photo">
                        {subjectPhoto && <img src={subjectPhoto} alt={`${subjectName}`} />}
                    </div>
                    <div className="panel">
                        <div className="panel-header" style={{margin: '-1.5rem -1.5rem 1rem -1.5rem'}}>Subject Bio</div>
                        <table className="detail-bio-table">
                            <tbody>
                                <tr><td>Name:</td><td>{subjectName}</td></tr>
                                <tr><td>Alias:</td><td>{alias || 'N/A'}</td></tr>
                                <tr><td>Status:</td><td>{status || 'Unknown'}</td></tr>
                                <tr><td>Occupation:</td><td>{occupation || 'N/A'}</td></tr>
                                <tr><td>Last Location:</td><td>
                                    {lastKnownLocation || 'N/A'}
                                    {locationTime && <span style={{display: 'block', color: 'var(--border-color)'}}>{locationTime}</span>}
                                </td></tr>
                            </tbody>
                        </table>
                    </div>
                </div>
                <div className="detail-right-column">
                    <div className="panel">
                        <div className="panel-header" style={{margin: '-1.5rem -1.5rem 1rem -1.5rem'}}>Personal Origins</div>
                        <p className="detail-origins-text">{personalOrigins || 'No data available.'}</p>
                    </div>
                    {biometrics && (
                        <div className="panel">
                            <div className="panel-header" style={{margin: '-1.5rem -1.5rem 1rem -1.5rem'}}>Biometric Analysis</div>
                            <div className="data-analysis-section" style={{borderTop: 'none', paddingTop: 0, marginTop: 0}}>
                                <div className="analysis-chart-group">
                                    <div className="analysis-title">VOICE ANALYSIS</div>
                                    <div className="bar-charts-container">
                                        <div className="bar-chart"><span className="bar-label">Stress Level</span><div className="bar-track"><div className="bar-fill" style={{width: `${biometrics.stressLevel || 0}%`}}></div></div></div>
                                        <div className="bar-chart"><span className="bar-label">Deception</span><div className="bar-track"><div className="bar-fill" style={{width: `${biometrics.deception || 0}%`}}></div></div></div>
                                    </div>
                                </div>
                                <div className="analysis-chart-group">
                                    <div className="analysis-title">PSYCH PROFILE</div>
                                    <div className="bar-charts-container">
                                        <div className="bar-chart"><span className="bar-label">Aggression</span><div className="bar-track"><div className="bar-fill" style={{width: `${biometrics.aggression || 0}%`}}></div></div></div>
                                        <div className="bar-chart"><span className="bar-label">Stability</span><div className="bar-track"><div className="bar-fill" style={{width: `${biometrics.stability || 0}%`}}></div></div></div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
};

const CaseFileForm = ({ onSave, initialData }) => {
    const defaultBiometrics = { stressLevel: 0, deception: 0, aggression: 0, stability: 100 };
    const [formData, setFormData] = useState({
        subjectName: '', alias: '', status: 'Active', occupation: '',
        lastKnownLocation: '', personalOrigins: '', subjectPhoto: null,
        faceDescriptor: null, biometrics: defaultBiometrics, ...initialData
    });
    const [errors, setErrors] = useState<{ subjectName?: string }>({});
    const [isCameraOn, setIsCameraOn] = useState(false);
    const videoRef = useRef(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const streamRef = useRef(null);
    const fileInputRef = useRef(null);
    
    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleBiometricsChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({
            ...prev,
            biometrics: { ...prev.biometrics, [name]: parseInt(value, 10) }
        }));
    };

    const handleStartCamera = async () => {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                streamRef.current = stream;
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                }
                setIsCameraOn(true);
            } catch (err) {
                console.error("Error accessing camera: ", err);
                alert("Could not access camera. Please check permissions.");
            }
        }
    };

    const handleStopCamera = () => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(track => track.stop());
        }
        setIsCameraOn(false);
    };

    const handleCapturePhoto = async () => {
        if (videoRef.current && canvasRef.current) {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const context = canvas.getContext('2d');
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg');
            setFormData(prev => ({ ...prev, subjectPhoto: dataUrl }));

            const detection = await faceapi.detectSingleFace(canvas, new faceapi.TinyFaceDetectorOptions())
                .withFaceLandmarks().withFaceDescriptor();

            if (detection) {
                setFormData(prev => ({ ...prev, faceDescriptor: detection.descriptor }));
                alert("Facial descriptor captured successfully.");
            } else {
                 setFormData(prev => ({ ...prev, faceDescriptor: null }));
                 alert("No face detected in capture. Descriptor not saved.");
            }
            handleStopCamera();
        }
    };
    
    const handlePhotoUpload = async (e) => {
        if (e.target.files && e.target.files[0]) {
            const reader = new FileReader();
            reader.onload = async (event) => {
                const imageUrl = event.target.result as string;
                setFormData(prev => ({ ...prev, subjectPhoto: imageUrl }));

                const img = document.createElement('img');
                img.src = imageUrl;
                img.onload = async () => {
                    const detection = await faceapi.detectSingleFace(img, new faceapi.TinyFaceDetectorOptions())
                        .withFaceLandmarks().withFaceDescriptor();
                    if (detection) {
                        setFormData(prev => ({...prev, faceDescriptor: detection.descriptor }));
                        alert("Facial descriptor captured from uploaded image.");
                    } else {
                        setFormData(prev => ({ ...prev, faceDescriptor: null }));
                        alert("No face detected in uploaded image.");
                    }
                };
            };
            reader.readAsDataURL(e.target.files[0]);
        }
    };

    const validate = () => {
        const newErrors: { subjectName?: string } = {};
        if (!formData.subjectName.trim()) {
            newErrors.subjectName = 'Subject Name is required.';
        }
        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleSave = (e) => {
        e.preventDefault();
        if (validate()) {
            onSave(formData);
        }
    };
    
    useEffect(() => {
        return () => { // Cleanup: stop camera when component unmounts
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(track => track.stop());
            }
        }
    }, []);

    return (
        <section className="panel form-panel" aria-labelledby="form-title">
            <div id="form-title" className="panel-header">
                {formData.caseId ? `Edit Case File: ${formData.caseId}` : 'Create New Case File'}
            </div>
            <form onSubmit={handleSave} className="form-container">
                <div className="photo-section">
                    <div className="photo-display">
                        {isCameraOn ? <video ref={videoRef} autoPlay playsInline muted /> :
                         formData.subjectPhoto ? <img src={formData.subjectPhoto} alt="Subject" /> :
                         <div className="photo-placeholder">NO IMAGE</div>}
                    </div>
                    <div className="photo-controls">
                        {isCameraOn ? (
                            <>
                                <button type="button" onClick={handleCapturePhoto}>Capture</button>
                                <button type="button" onClick={handleStopCamera}>Stop Camera</button>
                            </>
                        ) : (
                            <>
                                <button type="button" onClick={handleStartCamera}>Start Camera</button>
                                <input type="file" ref={fileInputRef} onChange={handlePhotoUpload} accept="image/*" style={{ display: 'none' }}/>
                                <button type="button" onClick={() => fileInputRef.current?.click()}>Upload Photo</button>
                            </>
                        )}
                    </div>
                    <canvas ref={canvasRef} style={{ display: 'none' }} />
                </div>
                <div className="form-grid">
                    <div className={`form-group ${errors.subjectName ? 'error' : ''}`}>
                        <label htmlFor="subjectName" className="required">Subject Name</label>
                        <input type="text" id="subjectName" name="subjectName" value={formData.subjectName} onChange={handleChange} required />
                        {errors.subjectName && <span className="error-message">{errors.subjectName}</span>}
                    </div>
                    <div className="form-group">
                        <label htmlFor="alias">Alias</label>
                        <input type="text" id="alias" name="alias" value={formData.alias} onChange={handleChange} />
                    </div>
                    <div className="form-group">
                        <label htmlFor="status">Status</label>
                        <select id="status" name="status" value={formData.status} onChange={handleChange}>
                            <option>Active</option><option>Inactive</option><option>Unknown</option><option>Terminated</option>
                        </select>
                    </div>
                    <div className="form-group">
                        <label htmlFor="occupation">Occupation</label>
                        <input type="text" id="occupation" name="occupation" value={formData.occupation} onChange={handleChange} />
                    </div>
                    <div className="form-group full-width">
                        <label htmlFor="lastKnownLocation">Last Known Location</label>
                        <input type="text" id="lastKnownLocation" name="lastKnownLocation" value={formData.lastKnownLocation} onChange={handleChange} />
                    </div>
                    <div className="form-group full-width personal-origins-group">
                        <label htmlFor="personalOrigins">Personal Origins / Dossier</label>
                        <textarea id="personalOrigins" name="personalOrigins" value={formData.personalOrigins} onChange={handleChange} />
                    </div>
                    <div className="data-analysis-section">
                        <div className="analysis-chart-group">
                            <div className="analysis-title">VOICE ANALYSIS (SIM)</div>
                            <div className="bar-charts-container">
                                <div className="bar-chart"><span className="bar-label">Stress Level</span><input type="range" name="stressLevel" value={formData.biometrics.stressLevel} onChange={handleBiometricsChange} /></div>
                                <div className="bar-chart"><span className="bar-label">Deception</span><input type="range" name="deception" value={formData.biometrics.deception} onChange={handleBiometricsChange} /></div>
                            </div>
                        </div>
                        <div className="analysis-chart-group">
                            <div className="analysis-title">PSYCH PROFILE (SIM)</div>
                             <div className="bar-charts-container">
                                <div className="bar-chart"><span className="bar-label">Aggression</span><input type="range" name="aggression" value={formData.biometrics.aggression} onChange={handleBiometricsChange} /></div>
                                <div className="bar-chart"><span className="bar-label">Stability</span><input type="range" name="stability" value={formData.biometrics.stability} onChange={handleBiometricsChange} /></div>
                            </div>
                        </div>
                    </div>
                    <div className="form-actions">
                        <button type="submit">Save Case File</button>
                    </div>
                </div>
            </form>
        </section>
    );
};

const root = createRoot(document.getElementById('root'));
root.render(<App />);