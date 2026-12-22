import React, { useState, useEffect } from 'react';
import ReactModal from 'react-modal';
import { checkHealthy, uploadCsv, HomeLocationInfo } from './api';
import { BarLoader } from 'react-spinners';

export const WaitAndUploadModal = ({
  showModal,
  onClose,
  onUploadComplete,
  notice,
}: {
  showModal: boolean;
  onClose: () => void;
  onUploadComplete: (key: string, homeLocation?: HomeLocationInfo) => void;
  /** Shown above the upload prompt, e.g. why the CSV is being asked for again. */
  notice?: string;
}) => {
  const [healthCheck, setHealthCheck] = useState<boolean | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(false);

  useEffect(() => {
    // Only check health when modal is actually shown
    if (showModal && healthCheck === null) {
      checkHealthy().then(setHealthCheck);
    }
  }, [showModal, healthCheck]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(false);
    try {
      const { key, home_location } = await uploadCsv(file);
      onUploadComplete(key, home_location);
    } catch (error) {
      console.error('Upload error:', error);
      setUploadError(true);
    } finally {
      setUploading(false);
      e.target.value = ''; // so choosing the same file again fires onChange
    }
  };

  return (
    <ReactModal
      isOpen={showModal}
      contentLabel="WaitAndUploadModal"
      shouldCloseOnOverlayClick={true}
      onRequestClose={onClose}
      style={{
        overlay: { zIndex: 10000, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
        content: {
          position: 'relative',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: '400px',
          height: '300px',
          padding: '20px',
        },
      }}
      ariaHideApp={false}
    >
      <div>
        <button onClick={onClose}>Close</button>
        <p>
          🦉👁️ Upload your eBird data export to map your own life list: where
          you first saw each species, and where to go for the ones you still
          need. The rest of the map works without it. You can request an export
          from eBird here:{' '}
          <a
            href="https://ebird.org/downloadMyData"
            target="_blank"
            rel="noreferrer"
          >
            https://ebird.org/downloadMyData
          </a>
        </p>
        {notice && <p>⚠️ {notice}</p>}
        <div>
          {uploadError && (
            <p>
              🚨 That upload failed. Check that it is the MyEBirdData.csv from
              your eBird export and try again.
            </p>
          )}
          {uploading && (
            <div>
              <BarLoader width={50} />
              <p>📡 Uploading... this might take a minute or 2.</p>
            </div>
          )}
          {healthCheck === null &&
            "🛌 Waiting to hear from the server... this might take a minute or 2 if it's starting up. (Seriously!)"}
          {healthCheck === false &&
            '🚨 Server is unhealthy! Please try again later.'}
          {healthCheck === true && (
            <>
              <label htmlFor="file">📄 Upload your eBird export here:</label>
              <input
                id="file"
                name="file"
                type="file"
                onChange={handleFileChange}
                accept=".csv"
                disabled={uploading}
              />
            </>
          )}
        </div>

        <br />
      </div>
    </ReactModal>
  );
};
