import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface AuctionData {
  id: string;
  name: string;
  encryptedValue: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
}

interface AuctionStats {
  totalAuctions: number;
  verifiedAuctions: number;
  activeBids: number;
  totalVolume: number;
}

interface Step {
  number: number;
  title: string;
  description: string;
  icon: string;
}

interface UserAction {
  timestamp: number;
  action: string;
  auctionId: string;
  status: string;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [auctions, setAuctions] = useState<AuctionData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingAuction, setCreatingAuction] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending" as const, 
    message: "" 
  });
  const [newAuctionData, setNewAuctionData] = useState({ 
    name: "", 
    bidAmount: "", 
    description: "" 
  });
  const [selectedAuction, setSelectedAuction] = useState<AuctionData | null>(null);
  const [stats, setStats] = useState<AuctionStats>({ 
    totalAuctions: 0, 
    verifiedAuctions: 0, 
    activeBids: 0, 
    totalVolume: 0 
  });
  const [userActions, setUserActions] = useState<UserAction[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<string[]>([
    "Welcome to BlackBox Auction",
    "FHE encryption is active",
    "System running optimally"
  ]);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showConnectPrompt, setShowConnectPrompt] = useState(false);

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  const steps: Step[] = [
    { number: 1, title: "Encrypt Bid", description: "Use FHE to encrypt your bid", icon: "🔐" },
    { number: 2, title: "Submit Auction", description: "Create sealed auction listing", icon: "📤" },
    { number: 3, title: "Homomorphic Compare", description: "Compare bids privately", icon: "⚖️" },
    { number: 4, title: "Verify Decryption", description: "Validate winning bid", icon: "✅" },
    { number: 5, title: "Settle", description: "Complete transaction privately", icon: "💰" }
  ];

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setAuctions([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const auctionsList: AuctionData[] = [];
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          auctionsList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: businessId,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading auction data:', e);
        }
      }
      setAuctions(auctionsList);
      calculateStats(auctionsList);
    } catch (e) {
      console.error('Failed to load data from blockchain:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setAuctions([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const calculateStats = (auctionList: AuctionData[]) => {
    const totalAuctions = auctionList.length;
    const verifiedAuctions = auctionList.filter(a => a.isVerified).length;
    const activeBids = auctionList.filter(a => !a.isVerified).length;
    const totalVolume = auctionList.reduce((sum, a) => sum + a.publicValue1, 0);
    setStats({ totalAuctions, verifiedAuctions, activeBids, totalVolume });
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create auctions" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM initializing" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createAuction = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingAuction(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating auction with FHE encryption..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      const bidValue = parseInt(newAuctionData.bidAmount) || 0;
      const businessId = `auction-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, bidValue);
      const tx = await contract.createBusinessData(
        businessId,
        newAuctionData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        bidValue,
        0,
        newAuctionData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction..." });
      await tx.wait();
      addUserAction("Create Auction", businessId, "success");
      addNotification(`Auction ${newAuctionData.name} created`);
      setTransactionStatus({ visible: true, status: "success", message: "Auction created successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      await loadData();
      setShowCreateModal(false);
      setNewAuctionData({ name: "", bidAmount: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Submission failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      addUserAction("Create Auction", "failed", "error");
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingAuction(false); 
    }
  };

  const handleDecryptClick = async (auctionId: string) => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(auctionId);
  };

  const decryptData = async (auctionId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(auctionId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(auctionId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(auctionId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      addUserAction("Decrypt Bid", auctionId, "success");
      addNotification(`Bid decrypted for auction ${auctionId}`);
      setTransactionStatus({ visible: true, status: "success", message: "Decryption verified!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      addUserAction("Decrypt Bid", "failed", "error");
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
  };

  const handleIsAvailable = async () => {
    try {
      const contract = await getContractReadOnly();
      if (contract) {
        const result = await contract.isAvailable();
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Contract is available" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        addUserAction("Check Availability", "success", "success");
      }
    } catch (error) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Check failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const handleSetData = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setTransactionStatus({ visible: true, status: "pending", message: "Setting data..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract");
      const testValue = Math.floor(Math.random() * 1000) + 1;
      const testId = `test-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, testValue);
      const tx = await contract.createBusinessData(
        testId,
        "Test Auction",
        encryptedResult.encryptedData,
        encryptedResult.proof,
        testValue,
        0,
        "Test description"
      );
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Test data set!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      addUserAction("Set Test Data", testId, "success");
      addNotification("Test auction created");
      await loadData();
    } catch (error) {
      setTransactionStatus({ visible: true, status: "error", message: "Set data failed" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const handleGetData = async () => {
    try {
      const contract = await getContractReadOnly();
      if (contract) {
        const ids = await contract.getAllBusinessIds();
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: `Retrieved ${ids.length} auctions` 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        addUserAction("Get All Data", `${ids.length} items`, "success");
      }
    } catch (error) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Get data failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const addUserAction = (action: string, auctionId: string, status: string) => {
    const newAction: UserAction = {
      timestamp: Date.now(),
      action,
      auctionId,
      status
    };
    setUserActions(prev => [newAction, ...prev.slice(0, 9)]);
  };

  const addNotification = (message: string) => {
    setNotifications(prev => [message, ...prev.slice(0, 4)]);
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted auction house...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>BlackBox Auction</h1>
          <p>Opaque NFT Auction House</p>
        </div>
        
        <div className="header-actions">
          <button onClick={handleIsAvailable} className="action-btn">Check Contract</button>
          <button onClick={handleSetData} className="action-btn">Set Test Data</button>
          <button onClick={handleGetData} className="action-btn">Get All Data</button>
          <button onClick={() => setShowNotifications(!showNotifications)} className="notification-btn">
            🔔 {notifications.length > 0 && <span className="notification-badge">{notifications.length}</span>}
          </button>
          <button 
            onClick={handleCreateClick} 
            className="create-btn"
            disabled={!isConnected || !isInitialized}
          >
            + New Auction
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      {showNotifications && (
        <div className="notifications-panel">
          <div className="notifications-header">
            <h3>System Notifications</h3>
            <button onClick={() => setShowNotifications(false)} className="close-notifications">×</button>
          </div>
          <div className="notifications-list">
            {notifications.map((note, index) => (
              <div key={index} className="notification-item">
                <div className="notification-icon">📢</div>
                <div className="notification-content">{note}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      
      <div className="main-content">
        <div className="center-radial-layout">
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon">🏷️</div>
              <div className="stat-value">{stats.totalAuctions}</div>
              <div className="stat-label">Total Auctions</div>
            </div>
            <div className="stat-card">
              <div className="stat-icon">✅</div>
              <div className="stat-value">{stats.verifiedAuctions}</div>
              <div className="stat-label">Verified Bids</div>
            </div>
            <div className="stat-card">
              <div className="stat-icon">🔐</div>
              <div className="stat-value">{stats.activeBids}</div>
              <div className="stat-label">Active Bids</div>
            </div>
            <div className="stat-card">
              <div className="stat-icon">💰</div>
              <div className="stat-value">{stats.totalVolume}</div>
              <div className="stat-label">Total Volume</div>
            </div>
          </div>
          
          <div className="steps-guide">
            <h2>FHE Auction Process</h2>
            <div className="steps-container">
              {steps.map(step => (
                <div key={step.number} className="step-item">
                  <div className="step-number">{step.number}</div>
                  <div className="step-content">
                    <div className="step-icon">{step.icon}</div>
                    <h4>{step.title}</h4>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          
          <div className="auctions-section">
            <div className="section-header">
              <h2>Live Auctions</h2>
              <div className="header-actions">
                <button onClick={loadData} className="refresh-btn" disabled={isRefreshing}>
                  {isRefreshing ? "Refreshing..." : "🔄"}
                </button>
              </div>
            </div>
            
            <div className="auctions-list">
              {auctions.length === 0 ? (
                <div className="no-auctions">
                  <p>No auctions found</p>
                  <button onClick={handleCreateClick} className="create-btn">
                    Create First Auction
                  </button>
                </div>
              ) : auctions.map((auction, index) => (
                <div className="auction-item" key={index}>
                  <div className="auction-header">
                    <h3>{auction.name}</h3>
                    <span className={`status-badge ${auction.isVerified ? 'verified' : 'sealed'}`}>
                      {auction.isVerified ? 'Verified' : 'Sealed'}
                    </span>
                  </div>
                  <div className="auction-description">{auction.description}</div>
                  <div className="auction-details">
                    <div className="detail-item">
                      <span>Creator:</span>
                      <span>{auction.creator.substring(0, 6)}...{auction.creator.substring(38)}</span>
                    </div>
                    <div className="detail-item">
                      <span>Timestamp:</span>
                      <span>{new Date(auction.timestamp * 1000).toLocaleDateString()}</span>
                    </div>
                    <div className="detail-item">
                      <span>Bid Status:</span>
                      <span>{auction.isVerified ? 
                        `Decrypted: ${auction.decryptedValue}` : 
                        '🔒 Encrypted'
                      }</span>
                    </div>
                  </div>
                  <div className="auction-actions">
                    <button 
                      onClick={() => handleDecryptClick(auction.id)}
                      className={`decrypt-btn ${auction.isVerified ? 'decrypted' : ''}`}
                      disabled={!isConnected || !isInitialized}
                    >
                      {auction.isVerified ? '✅ Verified' : '🔓 Verify Bid'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          
          <div className="user-history">
            <h2>Your Actions</h2>
            <div className="history-list">
              {userActions.length === 0 ? (
                <p className="no-history">No actions yet</p>
              ) : userActions.map((action, index) => (
                <div key={index} className="history-item">
                  <div className="action-icon">{action.status === 'success' ? '✅' : '❌'}</div>
                  <div className="action-details">
                    <div className="action-title">{action.action}</div>
                    <div className="action-meta">
                      <span>{new Date(action.timestamp).toLocaleTimeString()}</span>
                      <span>{action.auctionId}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreateAuction 
          onSubmit={createAuction} 
          onClose={() => setShowCreateModal(false)} 
          creating={creatingAuction} 
          auctionData={newAuctionData} 
          setAuctionData={setNewAuctionData}
          isEncrypting={isEncrypting}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

const ModalCreateAuction: React.FC<{
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  auctionData: any;
  setAuctionData: (data: any) => void;
  isEncrypting: boolean;
}> = ({ onSubmit, onClose, creating, auctionData, setAuctionData, isEncrypting }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (name === 'bidAmount') {
      const intValue = value.replace(/[^\d]/g, '');
      setAuctionData({ ...auctionData, [name]: intValue });
    } else {
      setAuctionData({ ...auctionData, [name]: value });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="create-auction-modal">
        <div className="modal-header">
          <h2>New Sealed Auction</h2>
          <button onClick={onClose} className="close-modal">×</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <strong>FHE 🔐 Sealed Bid Auction</strong>
            <p>Bid amount encrypted with Zama FHE (Integer only)</p>
          </div>
          
          <div className="form-group">
            <label>Auction Name *</label>
            <input 
              type="text" 
              name="name" 
              value={auctionData.name} 
              onChange={handleChange} 
              placeholder="Enter auction name..." 
            />
          </div>
          
          <div className="form-group">
            <label>Bid Amount (Integer only) *</label>
            <input 
              type="number" 
              name="bidAmount" 
              value={auctionData.bidAmount} 
              onChange={handleChange} 
              placeholder="Enter bid amount..." 
              step="1"
              min="0"
            />
            <div className="data-type-label">FHE Encrypted Integer</div>
          </div>
          
          <div className="form-group">
            <label>Description</label>
            <textarea 
              name="description" 
              value={auctionData.description} 
              onChange={handleChange} 
              placeholder="Enter description..." 
              rows={3}
            />
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || isEncrypting || !auctionData.name || !auctionData.bidAmount} 
            className="submit-btn"
          >
            {creating || isEncrypting ? "Encrypting..." : "Create Auction"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;