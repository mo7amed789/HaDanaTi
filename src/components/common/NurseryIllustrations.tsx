import React from 'react';

export function CartoonChildArt({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 180 180" fill="none" aria-hidden="true" focusable="false">
    <circle cx="90" cy="90" r="73" fill="#F7DDAA" opacity="0.38" />
    <path d="M52 72C50 45 69 27 93 27C119 27 133 47 130 72C118 62 107 58 90 59C75 59 65 64 52 72Z" fill="#6F4B43" />
    <circle cx="91" cy="78" r="40" fill="#FFD9B7" />
    <path d="M51 75C50 49 70 31 94 31C115 31 130 45 131 66C115 57 104 52 89 54C74 55 62 64 51 75Z" fill="#7C5548" />
    <circle cx="76" cy="80" r="4" fill="#413A39" /><circle cx="106" cy="80" r="4" fill="#413A39" />
    <path d="M83 96Q91 103 99 96" stroke="#A96159" strokeWidth="3" strokeLinecap="round" />
    <path d="M76 112C78 106 104 106 108 112L116 144H64L76 112Z" fill="#8DB7D8" />
    <path d="M64 143H116V153H64V143Z" fill="#F2B48F" />
    <path d="M70 122L52 136M110 122L128 136" stroke="#FFD9B7" strokeWidth="12" strokeLinecap="round" />
    <circle cx="52" cy="136" r="7" fill="#FFD9B7" /><circle cx="128" cy="136" r="7" fill="#FFD9B7" />
    <path d="M77 153V166M103 153V166" stroke="#6B7EA5" strokeWidth="9" strokeLinecap="round" />
    <path d="M69 167H84M96 167H111" stroke="#514A66" strokeWidth="7" strokeLinecap="round" />
    <circle cx="56" cy="104" r="7" fill="#F1A6A0" opacity="0.7" /><circle cx="125" cy="104" r="7" fill="#F1A6A0" opacity="0.7" />
  </svg>;
}

export function NatureArt({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 240 180" fill="none" aria-hidden="true" focusable="false">
    <path d="M15 151C57 141 85 146 119 151C154 156 183 143 225 151V180H15V151Z" fill="#B9D6B1" />
    <path d="M35 151V73" stroke="#8E694D" strokeWidth="9" strokeLinecap="round" />
    <path d="M35 86C12 84 10 58 31 53C40 32 72 37 77 59C94 62 91 87 72 90C57 93 46 83 35 86Z" fill="#8FC59A" />
    <path d="M35 113L18 98M35 101L53 86" stroke="#6D9D76" strokeWidth="6" strokeLinecap="round" />
    <path d="M177 151V102" stroke="#8E694D" strokeWidth="7" strokeLinecap="round" />
    <path d="M177 112C160 109 160 88 177 84C183 66 208 70 211 88C226 90 225 111 210 114C197 117 188 109 177 112Z" fill="#A8D1B0" />
    <path d="M81 151C81 136 91 128 101 128C111 128 121 136 121 151" fill="#F2B2A0" />
    <circle cx="101" cy="121" r="8" fill="#E78372" />
    <path d="M140 151C140 138 148 132 156 132C164 132 172 138 172 151" fill="#C6A9D8" />
    <circle cx="156" cy="126" r="7" fill="#F4C96B" />
    <path d="M132 45C144 29 163 28 176 43C192 39 204 50 201 64H121C119 53 124 47 132 45Z" fill="#FFFDF8" />
    <circle cx="44" cy="36" r="4" fill="#F4C96B" /><circle cx="215" cy="77" r="3" fill="#B797C8" />
  </svg>;
}
