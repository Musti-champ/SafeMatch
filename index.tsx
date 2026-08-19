import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleGenAI } from "@google/genai";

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
    const [ipDetails, setIpDetails] = useState(null);
    const [signalDetails, setSignalDetails] = useState(null);
    const [networkPath, setNetworkPath] = useState([]);
    const intervalRef = useRef<number>(null);
    const aiRef = useRef(null);

    const baseStations = [
        { id: 'ST-01', x: 10, y: 15 },
        { id: 'ST-02', x: 85, y: 20 },
        { id: 'ST-03', x: 40, y: 85 },
        { id: 'SAT-alpha', x: 90, y: 90 },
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

            const isMobileTrack = ['Mobile Number', 'IMEI'].includes(activeIdentifier.type);
            const isSatelliteTrack = activeIdentifier.type === 'Satellite Uplink';
            const isIpTrack = activeIdentifier.type === 'IP Address';
            
            setSignalDetails(null);
            setIpDetails(null);
            setNetworkPath([]);

            if (isIpTrack) {
                setIpDetails(generateMockIpDetails(activeIdentifier.value));
            } else if (isMobileTrack || isSatelliteTrack) {
                getCarrierDetails(activeIdentifier);
            }

            if (isMobileTrack || isIpTrack || isSatelliteTrack) {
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

        if (trackingType === 'Drone Surveillance') {
            setActiveIdentifier(null);
            setLog(prev => [`[${new Date().toLocaleTimeString()}] Deploying surveillance drone to ${trackingInput || 'center'}.`, ...prev]);
            setDroneState({
                active: true,
                altitude: 300,
                heading: 0,
                pos: { x: 50, y: 50 } // Can be enhanced to parse coords from input
            });
        } else {
            setDroneState(null);
            setActiveIdentifier({ type: trackingType, value: trackingInput });
        }
    };

    const handleStopTrack = () => {
        if (intervalRef.current) clearInterval(intervalRef.current);
        setLocationHistory([]);
        setActiveIdentifier(null);
        setNetworkPath([]);
        if (droneState) {
             setDroneState(null);
             setLog(prev => [`[${new Date().toLocaleTimeString()}] Drone recalled.`, ...prev]);
        }
    };
    
    const handleDroneControl = (action) => {
        setDroneState(prev => {
            if (!prev) return null;
            switch (action) {
                case 'ascend': return { ...prev, altitude: Math.min(1000, prev.altitude + 50) };
                case 'descend': return { ...prev, altitude: Math.max(100, prev.altitude - 50) };
                case 'rotate_cw': return { ...prev, heading: (prev.heading + 15) % 360 };
                case 'rotate_ccw': return { ...prev, heading: (prev.heading - 15 + 360) % 360 };
                default: return prev;
            }
        });
    };

    const handlePushToIntelClick = () => {
        if(activeIdentifier) onPushToIntel(activeIdentifier);
    };

    const handleExportClick = () => {
        if(activeIdentifier) {
            const exportData = {
                alias: activeIdentifier.value,
                lastKnownLocation: `Near Tower ${signalDetails?.towerId || baseStations[Math.floor(Math.random() * baseStations.length)].id}`,
                personalOrigins: `Subject tracked via ${activeIdentifier.type}. Requires further intelligence gathering.`
            };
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

    const renderControls = () => {
        if (droneState) {
            return (
                <div className="drone-controls">
                    <span className="drone-controls-label">DRONE CONTROL</span>
                    <button onClick={() => handleDroneControl('rotate_ccw')}>Rotate CCW</button>
                    <button onClick={() => handleDroneControl('rotate_cw')}>Rotate CW</button>
                    <button onClick={() => handleDroneControl('ascend')}>Ascend</button>
                    <button onClick={() => handleDroneControl('descend')}>Descend</button>
                    <button onClick={handleStopTrack} className="stop-track-btn">Recall</button>
                </div>
            );
        }
        if (activeIdentifier) {
            const label = isSatelliteTrackActive ? `UPLINK ACTIVE: ${activeIdentifier.value}` : `TRACKING: ${activeIdentifier.type} - ${activeIdentifier.value}`;
            return (
                <div className="active-track-actions">
                    <span className="active-track-label">{label}</span>
                    <button type="button" onClick={handleStopTrack} className="stop-track-btn">Stop</button>
                    <button type="button" onClick={handlePushToIntelClick}>Push to Intel</button>
                    {activeIdentifier.type === 'IP Address' ? 
                        <button type="button" onClick={handleExportIpDetailsClick} disabled={!ipDetails}>Export IP Details</button> :
                        <button type="button" onClick={handleExportClick}>Export Case File</button>
                    }
                </div>
            );
        }
        return (
            <form onSubmit={handleStartTrack} className="tracker-form-grid">
                <div className="form-group">
                    <label htmlFor="trackingType">Vector Type</label>
                    <select id="trackingType" value={trackingType} onChange={e => setTrackingType(e.target.value)}>
                        <option value="IMEI">IMEI</option>
                        <option value="Mobile Number">Mobile Number</option>
                        <option value="IP Address">IP Address</option>
                        <option value="Drone Surveillance">Drone Surveillance</option>
                    </select>
                </div>
                <div className="form-group">
                    <label htmlFor="trackingInput">Identifier / Coordinates</label>
                    <input type="text" id="trackingInput" value={trackingInput} onChange={e => setTrackingInput(e.target.value)} placeholder={trackingType === 'Drone Surveillance' ? 'Optional: Lat/Lon' : 'Enter identifier...'}/>
                </div>
                <button type="submit">Initiate</button>
            </form>
        );
    };

    return (
        <section className="panel global-tracker-panel" aria-labelledby="global-tracker-title">
            <div id="global-tracker-title" className="panel-header">Global Tracking & Coordination</div>
            <div className="global-tracker-controls">
                {renderControls()}
            </div>

            <div className="tracking-container-wrapper">
                <div className="tracking-container">
                    <div className={`map-container ${isSatelliteTrackActive ? 'satellite-view' : ''}`}>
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
                                        <g className={`target-marker ${isSatelliteTrackActive ? 'satellite-lock' : ''}`} style={{ transform: `translate(${targetPos.x}px, ${targetPos.y}px)` }}>
                                            <circle cx="0" cy="0" r="1.5" />
                                            <circle cx="0" cy="0" r="1.5" className="pulse" />
                                        </g>
                                    </>
                                )}
                                {droneState && (
                                    <>
                                        <g className="drone-marker" style={{ transform: `translate(${droneState.pos.x}px, ${droneState.pos.y}px)` }}>
                                            <path d="M0 -2 L2 1 L0 0 L-2 1 Z" />
                                        </g>
                                        <g className="drone-feed-overlay">
                                            <g clipPath="url(#droneViewClip)">
                                                <rect x="5" y="55" width="40" height="40" fill="#021027" />
                                                <g style={{
                                                    transform: `
                                                        rotate(${-droneState.heading}, 25, 75)
                                                        translate(${25 - droneState.pos.x * (500 / droneState.altitude)}, ${75 - droneState.pos.y * (500 / droneState.altitude)})
                                                        scale(${500 / droneState.altitude})
                                                    `
                                                }}>
                                                    {Array.from({ length: 19 }).map((_, i) => (
                                                        <g key={`drone-grid-${i}`}>
                                                            <line x1={(i + 1) * 5} y1="0" x2={(i + 1) * 5} y2="100" className="map-grid" />
                                                            <line x1="0" y1={(i + 1) * 5} x2="100" y2={(i + 1) * 5} className="map-grid" />
                                                        </g>
                                                    ))}
                                                    {baseStations.map(s => (
                                                         <g key={`drone-station-${s.id}`}>
                                                            <circle cx={s.x} cy={s.y} r={s.id.startsWith('SAT') ? 1 : 0.5} className={s.id.startsWith('SAT') ? 'satellite-marker' : 'station-marker'} />
                                                         </g>
                                                    ))}
                                                </g>
                                                <rect x="5" y="55" width="40" height="40" fill="url(#scanlines)" opacity="0.1" />
                                            </g>
                                            <circle cx="25" cy="75" r="20" className="drone-feed-frame" />
                                            <text x="7" y="60" className="drone-telemetry">ALT: {droneState.altitude}m</text>
                                            <text x="7" y="65" className="drone-telemetry">HDG: {droneState.heading}°</text>
                                        </g>
                                    </>
                                )}
                            </svg>
                        )}
                    </div>
                    <div className="tracking-details-column">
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
                        {signalDetails && (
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
                            <div className="log-header">{isSatelliteTrackActive ? 'SAT-INTEL FEED' : 'RMP STATUS LOG'}</div>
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
                            {activeCase.lastKnownLocation &&
                                <div className="infocard-location">
                                    {activeCase.lastKnownLocation}
                                    {getLocationTime(activeCase.lastKnownLocation) && 
                                        <span className="infocard-time">{getLocationTime(activeCase.lastKnownLocation)}</span>
                                    }
                                </div>
                            }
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