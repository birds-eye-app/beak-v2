import React, { useState } from 'react';
import ReactModal from 'react-modal';
import { BarLoader } from 'react-spinners';
import { LifeData, parseExport, saveLifeData } from './lifeList';

export const WaitAndUploadModal = ({
  showModal,
  onClose,
  onUploadComplete,
  notice,
}: {
  showModal: boolean;
  onClose: () => void;
  onUploadComplete: (data: LifeData) => void;
  /** Shown above the upload prompt, e.g. why the CSV is being asked for again. */
  notice?: string;
}) => {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(false);
    try {
      // read and kept in this browser: the file is not sent anywhere
      const data = parseExport(await file.text());
      await saveLifeData(data);
      onUploadComplete(data);
    } catch (error) {
      console.error('Could not read the export:', error);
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
          🦉👁️ Choose your eBird data export to map your own lists: where you
          first saw each species, and where to go for the ones you still need.
          The file is read in this browser and stays here; it is not uploaded.
          The rest of the map works without it. You can request an export from
          eBird here:{' '}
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
              🚨 That file could not be read. Check that it is the
              MyEBirdData.csv from your eBird export and try again.
            </p>
          )}
          {uploading && (
            <div>
              <BarLoader width={50} />
              <p>📖 Reading your export…</p>
            </div>
          )}
          <label htmlFor="file">📄 Your eBird export:</label>
          <input
            id="file"
            name="file"
            type="file"
            onChange={handleFileChange}
            accept=".csv"
            disabled={uploading}
          />
        </div>

        <br />
      </div>
    </ReactModal>
  );
};
